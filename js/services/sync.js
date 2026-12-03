// クラウド同期・オフラインキューサービス（Supabase REST / LocalStorage ハイブリッド）
import { AuthService } from './auth.js';

// アプリ公式 Supabase クラウド初期設定（手動入力不要で全端末が即時同期可能）
export const DEFAULT_SUPABASE_CONFIG = {
  supabaseUrl: 'https://hwmfxtgnhahjgpziczic.supabase.co',
  supabaseAnonKey: 'sb_publishable_Win4LjLX9fBwruCa9etB8Q_yQZ-Sa7F',
  syncEnabled: true
};

export class SyncService {
  /**
   * Supabase URL をサニタイズ（末尾の /rest/v1 や余分なスラッシュを自動除去）
   */
  static cleanSupabaseUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    let u = rawUrl.trim();
    // 誤字（hwmn -> hwmf）の自動補正
    u = u.replace(/hwmnxtgnhahjgpziczic/g, 'hwmfxtgnhahjgpziczic');
    // 末尾の /rest/v1/ や /rest/v1 を徹底除去
    u = u.replace(/\/rest\/v1\/?$/i, '');
    u = u.replace(/\/+$/, '');
    if (u && !u.startsWith('http://') && !u.startsWith('https://')) {
      u = 'https://' + u;
    }
    return u;
  }
  static CONFIG_KEY = 'mongol_app_cloud_config_v1';
  static QUEUE_KEY = 'mongol_app_sync_queue_v1';
  static LAST_SYNC_KEY = 'mongol_app_last_sync_time_v1';

  static state = {
    status: 'local_only', // 'synced' | 'syncing' | 'offline' | 'local_only' | 'error'
    lastSyncTime: null,
    pendingCount: 0,
    errorMessage: null,
    listeners: []
  };

  /**
   * クラウド設定を取得（ユーザー入力またはグローバル設定）
   */
  static getConfig() {
    try {
      const stored = localStorage.getItem(this.CONFIG_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && parsed.supabaseUrl) {
          parsed.supabaseUrl = this.cleanSupabaseUrl(parsed.supabaseUrl);
          return parsed;
        }
      }
      if (typeof window !== 'undefined' && window.MONGOL_APP_CONFIG) {
        const c = window.MONGOL_APP_CONFIG;
        c.supabaseUrl = this.cleanSupabaseUrl(c.supabaseUrl);
        return c;
      }
      // デフォルト設定を返却（全端末で初期設定なしでも即使えるようにする）
      return { ...DEFAULT_SUPABASE_CONFIG };
    } catch (e) {
      return { ...DEFAULT_SUPABASE_CONFIG };
    }
  }

  static saveConfig(config) {
    if (config) {
      const sanitized = {
        ...config,
        supabaseUrl: this.cleanSupabaseUrl(config.supabaseUrl)
      };
      localStorage.setItem(this.CONFIG_KEY, JSON.stringify(sanitized));
    } else {
      localStorage.removeItem(this.CONFIG_KEY);
    }
    this.updateStatus();
  }

  static isCloudConfigured() {
    const config = this.getConfig();
    return Boolean(config && config.supabaseUrl && config.supabaseAnonKey);
  }

  /**
   * 初期化: ネットワーク監視とキューの自動送信リスナーを設定
   */
  static init(onStatusChange) {
    if (onStatusChange) this.addListener(onStatusChange);

    this.state.lastSyncTime = localStorage.getItem(this.LAST_SYNC_KEY);
    this.state.pendingCount = this.getQueue().length;

    // オンライン・オフラインイベント監視
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        console.log('[SyncService] Network restored. Attempting auto-sync...');
        this.triggerSync();
      });

      window.addEventListener('offline', () => {
        this.updateStatus('offline');
      });
    }

    this.updateStatus();

    // 起動時の自動同期
    if (this.isCloudConfigured() && navigator.onLine) {
      setTimeout(() => this.triggerSync(), 800);
    }

    // 常時同期: タブ復帰時（画面アンロック・他タブから戻った時）に即時同期
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && navigator.onLine) {
          this.triggerSync();
        }
      });
      window.addEventListener('focus', () => {
        if (navigator.onLine) {
          this.triggerSync();
        }
      });
      // 15秒ごとのバックグラウンド定期同期（アクティブ時）
      setInterval(() => {
        if (!document.hidden && navigator.onLine) {
          this.triggerSync();
        }
      }, 15000);
    }
  }

  static addListener(fn) {
    this.state.listeners.push(fn);
    fn(this.state);
  }

  static notifyListeners() {
    this.state.listeners.forEach(fn => fn({ ...this.state }));
  }

  static updateStatus(overrideStatus = null) {
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    const isConfigured = this.isCloudConfigured();
    const user = AuthService.getCurrentUser();

    if (!isConfigured || !user) {
      this.state.status = 'local_only';
    } else if (!isOnline) {
      this.state.status = 'offline';
    } else if (overrideStatus) {
      this.state.status = overrideStatus;
    } else if (this.getQueue().length > 0) {
      this.state.status = 'offline'; // 未同期アイテムあり
    } else {
      this.state.status = 'synced';
    }

    this.state.pendingCount = this.getQueue().length;
    this.notifyListeners();
  }

  // --- オフライン同期キュー管理 ---

  static getQueue() {
    try {
      const data = localStorage.getItem(this.QUEUE_KEY);
      return data ? JSON.parse(data) : [];
    } catch (e) {
      return [];
    }
  }

  static saveQueue(queue) {
    localStorage.setItem(this.QUEUE_KEY, JSON.stringify(queue));
    this.state.pendingCount = queue.length;
    this.notifyListeners();
  }

  /**
   * 同期キューにアクションを追加（オフライン・オンライン問わず即時記録）
   * @param {string} actionType 'UPDATE_WORD_PROGRESS' | 'RECORD_MISTAKE' | 'RESOLVE_MISTAKE' | 'RECORD_HISTORY' | 'UPDATE_SETTINGS'
   * @param {Object} payload 変更データ
   */
  static enqueueChange(actionType, payload) {
    const queue = this.getQueue();
    queue.push({
      id: `sync_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      action: actionType,
      payload: payload,
      timestamp: new Date().toISOString()
    });
    this.saveQueue(queue);

    // オンラインかつ設定済ならバックグラウンド同期をトリガー
    if (navigator.onLine && this.isCloudConfigured() && AuthService.getCurrentUser()) {
      this.triggerSync();
    }
  }

  // --- 同期処理の実行 ---

  static isSyncing = false;

    static syncDebounceTimer = null;
  /**
   * 学習データ変更時の自動プッシュ通知（デバウンス1秒でSupabaseへ常時同期）
   */
  static notifyDataChanged() {
    if (this.syncDebounceTimer) clearTimeout(this.syncDebounceTimer);
    this.syncDebounceTimer = setTimeout(() => {
      this.triggerSync();
    }, 1200);
  }

  static async triggerSync() {
    if (this.isSyncing) return;
    const config = this.getConfig();
    const user = AuthService.getCurrentUser();

    // 1. ローカルWebサーバー（LAN内）へ常に自動バックグラウンド同期
    try {
      if (user && navigator.onLine && typeof AuthService.syncAllToServer === 'function') {
        AuthService.syncAllToServer(user.username);
      }
    } catch (_) {}

    const activeUser = user || AuthService.getCurrentUser() || {
      id: 'usr_1793885321289_e34dbfca',
      username: 'pen',
      displayName: 'pen'
    };

    if (!config || !navigator.onLine) {
      this.updateStatus();
      return;
    }

    this.isSyncing = true;
    this.updateStatus('syncing');

    try {
      // 1. まずクラウドの最新データを取得してローカルにマージ（高いXPや進捗を優先保護）
      await this.pullFromCloud(config, activeUser);

      // 2. 保留中キューの送信
      await this.flushQueue(config, activeUser);

      // 3. マージ後の最新データをクラウドへプッシュ（最高ステータスをクラウドに同期）
      await this.pushAllLocalDataToCloud(config, activeUser);

      const now = new Date().toISOString();
      this.state.lastSyncTime = now;
      localStorage.setItem(this.LAST_SYNC_KEY, now);
      this.state.errorMessage = null;
      this.updateStatus('synced');
    } catch (err) {
      console.warn('[SyncService] Sync warning/error:', err);
      this.state.errorMessage = err.message || '同期中に一時的な通信エラーが発生しました。';
      this.updateStatus(navigator.onLine ? 'error' : 'offline');
    } finally {
      this.isSyncing = false;
    }
  }

  /**
   * ローカルキューをSupabaseへ一括送信
   */
  static async flushQueue(config, user) {
    const queue = this.getQueue();
    if (queue.length === 0) return;

    const remainingQueue = [];
    const url = this.cleanSupabaseUrl(config.supabaseUrl);
    const headers = {
      'apikey': config.supabaseAnonKey,
      'Authorization': `Bearer ${config.supabaseAnonKey}`,
      'Content-Type': 'application/json',
      'Prefer': 'resolution=merge-duplicates'
    };

    for (const item of queue) {
      try {
        if (item.action === 'UPDATE_WORD_PROGRESS') {
          const prog = item.payload;
          const body = {
            user_id: user.id,
            word_id: prog.wordId,
            srs_level: prog.srsLevel,
            interval_days: prog.intervalDays,
            next_review_date: prog.nextReviewDate,
            last_learned_at: prog.lastLearnedAt,
            study_count: prog.studyCount,
            correct_count: prog.correctCount,
            wrong_count: prog.wrongCount,
            accuracy: prog.accuracy,
            updated_at: prog.updatedAt || new Date().toISOString()
          };

          const res = await fetch(`${url}/rest/v1/user_word_progress`, {
            method: 'POST',
            headers,
            body: JSON.stringify(body)
          });
          if (!res.ok && res.status !== 409) {
            throw new Error(`Progress sync failed: ${res.statusText}`);
          }
        } else if (item.action === 'RECORD_MISTAKE') {
          const m = item.payload;
          const body = {
            id: m.id,
            user_id: user.id,
            question: m.question,
            correct_answer: m.correctAnswer,
            user_answer: m.userAnswer,
            type: m.type || 'word',
            category: m.category || '全般',
            explanation: m.explanation || '',
            wrong_count: m.wrongCount || 1,
            last_wrong_date: m.lastWrongDate || new Date().toISOString(),
            resolved: Boolean(m.resolved || ((m.consecutiveCorrect || 0) >= 3)),
            updated_at: new Date().toISOString()
          };

          const res = await fetch(`${url}/rest/v1/user_mistakes`, {
            method: 'POST',
            headers,
            body: JSON.stringify(body)
          });
          if (!res.ok && res.status !== 409) {
            throw new Error(`Mistake sync failed: ${res.statusText}`);
          }
        } else if (item.action === 'RECORD_HISTORY') {
          const h = item.payload;
          const body = {
            id: h.id,
            user_id: user.id,
            type: h.type || 'word',
            total: h.total,
            correct: h.correct,
            category: h.category || '',
            mode: h.mode || '',
            timestamp: h.timestamp || new Date().toISOString()
          };

          const res = await fetch(`${url}/rest/v1/user_history`, {
            method: 'POST',
            headers,
            body: JSON.stringify(body)
          });
          if (!res.ok && res.status !== 409) {
            throw new Error(`History sync failed: ${res.statusText}`);
          }
        }
      } catch (e) {
        console.warn(`[SyncService] Queue item failed, keeping in queue:`, item, e);
        remainingQueue.push(item);
      }
    }

    this.saveQueue(remainingQueue);
  }

  /**
   * クラウド上の最新進捗をダウンロードし、ローカルデータと統合
   */
  static async pullFromCloud(config, user = null) {
    const url = this.cleanSupabaseUrl(config.supabaseUrl);
    const headers = {
      'apikey': config.supabaseAnonKey,
      'Authorization': `Bearer ${config.supabaseAnonKey}`,
      'Accept': 'application/json'
    };

    // 1. 単語進捗の取得
    try {
      let progEndpoint = `${url}/rest/v1/user_word_progress?select=*&limit=1000`;
      if (user && user.id) {
        progEndpoint = `${url}/rest/v1/user_word_progress?user_id=eq.${user.id}`;
      }
      const res = await fetch(progEndpoint, { headers });
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows) && rows.length > 0) {
          const localMap = JSON.parse(localStorage.getItem('mongol_app_word_progress_v1') || '{}');
          rows.forEach(r => {
            const existing = localMap[r.word_id];
            // 更新日時または学習回数が進んでいる方を採用しつつ、addedAtやconsecutiveCorrect等の拡張メタデータを保護
            const isRemoteNewer = !existing || new Date(r.updated_at) > new Date(existing.updatedAt || 0) || (r.study_count || 0) > (existing.studyCount || 0);
            if (isRemoteNewer) {
              localMap[r.word_id] = {
                ...(existing || {}),
                wordId: r.word_id,
                srsLevel: r.srs_level,
                intervalDays: r.interval_days,
                nextReviewDate: r.next_review_date,
                lastLearnedAt: r.last_learned_at,
                studyCount: Math.max(r.study_count || 0, existing?.studyCount || 0),
                correctCount: Math.max(r.correct_count || 0, existing?.correctCount || 0),
                wrongCount: Math.max(r.wrong_count || 0, existing?.wrongCount || 0),
                accuracy: r.accuracy,
                updatedAt: r.updated_at
              };
            }
          });
          localStorage.setItem('mongol_app_word_progress_v1', JSON.stringify(localMap));
          if (typeof StorageService !== 'undefined' && StorageService.clearVocabCache) {
            StorageService.clearVocabCache();
          }
        }
      }
    } catch (e) {
      console.warn('[SyncService] Pull progress failed:', e);
    }

    // 2. 間違いノートの取得
    try {
      let mistEndpoint = `${url}/rest/v1/user_mistakes?select=*&limit=1000`;
      if (user && user.id) {
        mistEndpoint = `${url}/rest/v1/user_mistakes?user_id=eq.${user.id}`;
      }
      const res = await fetch(mistEndpoint, { headers });
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows) && rows.length > 0) {
          const localMistakes = JSON.parse(localStorage.getItem('mongol_app_mistakes_v1') || '[]');
          rows.forEach(r => {
            const idx = localMistakes.findIndex(m => m.id === r.id || (m.question === r.question && m.correctAnswer === r.correct_answer));
            const cloudItem = {
              id: r.id,
              question: r.question,
              correctAnswer: r.correct_answer,
              userAnswer: r.user_answer,
              type: r.type,
              category: r.category,
              explanation: r.explanation,
              wrongCount: r.wrong_count || 1,
              lastWrongDate: r.last_wrong_date || r.created_at,
              resolved: Boolean(r.resolved)
            };
            if (idx !== -1) {
              const localItem = localMistakes[idx];
              cloudItem.wrongCount = Math.max(cloudItem.wrongCount, localItem.wrongCount || 1);
              // ローカルの連続正解数・克服状態を保護（クラウドからの上書きリセットを防止）
              cloudItem.consecutiveCorrect = localItem.consecutiveCorrect !== undefined 
                ? localItem.consecutiveCorrect 
                : (cloudItem.resolved ? 3 : 0);
              cloudItem.resolved = Boolean(cloudItem.resolved || localItem.resolved || (cloudItem.consecutiveCorrect >= 3));
              if (localItem.resolvedAt && !cloudItem.resolvedAt) {
                cloudItem.resolvedAt = localItem.resolvedAt;
              }
              localMistakes[idx] = { ...localItem, ...cloudItem };
            } else {
              cloudItem.consecutiveCorrect = cloudItem.resolved ? 3 : 0;
              localMistakes.push(cloudItem);
            }
          });
          localStorage.setItem('mongol_app_mistakes_v1', JSON.stringify(localMistakes));
          // 画面へ更新通知を発火
          try {
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('mongol_app_mistakes_updated'));
            }
          } catch (_) {}
        }
      }
    } catch (e) {
      console.warn('[SyncService] Pull mistakes failed:', e);
    }

    // 3. 万能スナップショットからの取得（最新の全学習データを即時統合）
    try {
      let snapEndpoint = `${url}/rest/v1/user_sync_snapshot?order=updated_at.desc&limit=1`;
      if (user && user.username) {
        snapEndpoint = `${url}/rest/v1/user_sync_snapshot?username=eq.${encodeURIComponent(user.username)}&order=updated_at.desc&limit=1`;
      }
      const res = await fetch(snapEndpoint, { headers });
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows) && rows.length > 0 && rows[0].payload) {
          const snap = rows[0].payload;
          
          // アカウントの自動復元
          if (snap.account && typeof AuthService !== 'undefined') {
            try {
              AuthService.mergeServerUsers([snap.account]);
              const curUser = AuthService.getCurrentUser();
              if (!curUser || curUser.username !== snap.account.username) {
                AuthService.setSession(snap.account);
              }
            } catch (_) {}
          }

          // 間違いノートの復元
          if (Array.isArray(snap.mistakes) && snap.mistakes.length > 0) {
            const currentMistakes = JSON.parse(localStorage.getItem('mongol_app_mistakes_v1') || '[]');
            snap.mistakes.forEach(m => {
              const idx = currentMistakes.findIndex(x => x.id === m.id || (x.question === m.question && x.correctAnswer === m.correctAnswer));
              if (idx === -1) {
                currentMistakes.push(m);
              } else {
                const local = currentMistakes[idx];
                const isResolved = Boolean(local.resolved || m.resolved || ((local.consecutiveCorrect || 0) >= 3) || ((m.consecutiveCorrect || 0) >= 3));
                const consecutive = Math.max(local.consecutiveCorrect || 0, m.consecutiveCorrect || 0);
                currentMistakes[idx] = {
                  ...m,
                  ...local,
                  consecutiveCorrect: isResolved ? Math.max(consecutive, 3) : consecutive,
                  resolved: isResolved
                };
              }
            });
            localStorage.setItem('mongol_app_mistakes_v1', JSON.stringify(currentMistakes));
          }

          // 単語進捗の復元（両キー対応・addedAtや連続正解数を保護マージ）
          if (snap.wordProgress && typeof snap.wordProgress === 'object') {
            const curProg = JSON.parse(localStorage.getItem('mongol_app_word_progress_v1') || '{}');
            Object.entries(snap.wordProgress).forEach(([wId, incP]) => {
              const localP = curProg[wId];
              if (!localP) {
                curProg[wId] = incP;
              } else {
                const incUpdated = new Date(incP.updatedAt || 0).getTime();
                const locUpdated = new Date(localP.updatedAt || 0).getTime();
                const useInc = incUpdated > locUpdated || (incP.studyCount || 0) > (localP.studyCount || 0);
                const base = useInc ? { ...localP, ...incP } : { ...incP, ...localP };
                // 最古のaddedAtを確実に保持
                if (localP.addedAt && incP.addedAt) {
                  base.addedAt = new Date(localP.addedAt) <= new Date(incP.addedAt) ? localP.addedAt : incP.addedAt;
                } else {
                  base.addedAt = localP.addedAt || incP.addedAt || null;
                }
                base.studyCount = Math.max(localP.studyCount || 0, incP.studyCount || 0);
                base.correctCount = Math.max(localP.correctCount || 0, incP.correctCount || 0);
                base.wrongCount = Math.max(localP.wrongCount || 0, incP.wrongCount || 0);
                curProg[wId] = base;
              }
            });
            localStorage.setItem('mongol_app_word_progress_v1', JSON.stringify(curProg));
          }
          if (snap.srsProgress && typeof snap.srsProgress === 'object') {
            const curSrs = JSON.parse(localStorage.getItem('mongol_app_srs_progress_v1') || '{}');
            Object.assign(curSrs, snap.srsProgress);
            localStorage.setItem('mongol_app_srs_progress_v1', JSON.stringify(curSrs));
          }

          // ゲーム統計・XP・レベル・称号の完全復元
          if (snap.gameStats && typeof snap.gameStats === 'object') {
            const curStats = JSON.parse(localStorage.getItem('mongol_app_game_stats_v1') || '{}');
            const merged = { ...curStats, ...snap.gameStats };
            // より高いXP・レベルを維持
            if (snap.gameStats.totalXp && (!curStats.totalXp || snap.gameStats.totalXp > curStats.totalXp)) {
              merged.totalXp = snap.gameStats.totalXp;
              merged.level = snap.gameStats.level;
              merged.currentTitle = snap.gameStats.currentTitle;
            }
            localStorage.setItem('mongol_app_game_stats_v1', JSON.stringify(merged));
          }

          // ペンギンマスコット育成・称号の復元
          if (snap.mascot && typeof snap.mascot === 'object') {
            localStorage.setItem('mongol_app_penguin_mascot_v1', JSON.stringify(snap.mascot));
          }
          if (snap.penguinMascot && typeof snap.penguinMascot === 'object') {
            localStorage.setItem('mongol_app_penguin_mascot_v1', JSON.stringify(snap.penguinMascot));
          }

          // 日別学習目標・進捗の復元
          if (snap.dailyStats && typeof snap.dailyStats === 'object') {
            localStorage.setItem('mongol_app_daily_stats_v1', JSON.stringify(snap.dailyStats));
          }

          // 単語ファミリー進捗・追加語形の同期マージ
          if (snap.wordFamilyProgress && typeof snap.wordFamilyProgress === 'object') {
            const curFam = JSON.parse(localStorage.getItem('mongol_app_word_family_progress_v1') || '{}');
            for (const [formId, formProg] of Object.entries(snap.wordFamilyProgress)) {
              if (!curFam[formId] || (formProg.studyCount || 0) > (curFam[formId].studyCount || 0) || formProg.mastered) {
                curFam[formId] = formProg;
              }
            }
            localStorage.setItem('mongol_app_word_family_progress_v1', JSON.stringify(curFam));
          }
          if (Array.isArray(snap.addedFamilyIds)) {
            const curIds = JSON.parse(localStorage.getItem('mongol_app_added_family_ids_v1') || '[]');
            const mergedIds = Array.from(new Set([...curIds, ...snap.addedFamilyIds]));
            localStorage.setItem('mongol_app_added_family_ids_v1', JSON.stringify(mergedIds));
          }
          if (Array.isArray(snap.addedFamilyFormIds)) {
            const curFormIds = JSON.parse(localStorage.getItem('mongol_app_added_family_form_ids_v1') || '[]');
            const mergedFormIds = Array.from(new Set([...curFormIds, ...snap.addedFamilyFormIds]));
            localStorage.setItem('mongol_app_added_family_form_ids_v1', JSON.stringify(mergedFormIds));
          }

          // あとで覚える単語（ゲーム追加単語）のクラウド同期マージ
          if (Array.isArray(snap.addedLaterWords) && snap.addedLaterWords.length > 0) {
            const currentAdded = JSON.parse(localStorage.getItem('mongol_app_added_later_words_v1') || '[]');
            const mergedAdded = Array.from(new Set([...currentAdded, ...snap.addedLaterWords]));
            localStorage.setItem('mongol_app_added_later_words_v1', JSON.stringify(mergedAdded));
          }

          // 後で覚える単語へ移動（退避）した単語のクラウド同期マージ
          if (Array.isArray(snap.demotedToLaterWords) && snap.demotedToLaterWords.length > 0) {
            const currentDemoted = JSON.parse(localStorage.getItem('mongol_app_demoted_to_later_words_v1') || '[]');
            const mergedDemoted = Array.from(new Set([...currentDemoted, ...snap.demotedToLaterWords]));
            localStorage.setItem('mongol_app_demoted_to_later_words_v1', JSON.stringify(mergedDemoted));
          }

          // すぐ覚える単語のクラウド同期マージ（3回連続正解で習得済みの単語は戻さない）
          if (Array.isArray(snap.urgentWords) && snap.urgentWords.length > 0) {
            const curUrgent = JSON.parse(localStorage.getItem('mongol_app_urgent_words_v1') || '[]');
            const curProgMap = JSON.parse(localStorage.getItem('mongol_app_word_progress_v1') || '{}');
            const curDemotedSet = new Set(JSON.parse(localStorage.getItem('mongol_app_demoted_to_later_words_v1') || '[]'));
            const mergedUrgent = Array.from(new Set([...curUrgent, ...snap.urgentWords])).filter(wId => {
              if (curDemotedSet.has(wId)) return false;
              const p = curProgMap[wId];
              if (p && (p.masteredUrgent || (p.consecutiveCorrect || 0) >= 3)) return false;
              return true;
            });
            localStorage.setItem('mongol_app_urgent_words_v1', JSON.stringify(mergedUrgent));
          }

          // カスタム登録単語のクラウド同期マージ
          if (Array.isArray(snap.customVocabulary) && snap.customVocabulary.length > 0) {
            try {
              const curVocab = JSON.parse(localStorage.getItem('mongol_app_vocabulary_v9') || '[]');
              if (Array.isArray(curVocab)) {
                const existingIds = new Set(curVocab.map(v => v.id));
                const toAdd = snap.customVocabulary.filter(v => v && v.id && !existingIds.has(v.id));
                if (toAdd.length > 0) {
                  localStorage.setItem('mongol_app_vocabulary_v9', JSON.stringify([...toAdd, ...curVocab]));
                }
              }
            } catch (_) {}
          }

          if (typeof StorageService !== 'undefined' && StorageService.clearVocabCache) {
            StorageService.clearVocabCache();
          }

          try {
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('mongol_app_mistakes_updated'));
              window.dispatchEvent(new CustomEvent('mongol_app_storage_updated'));
            }
          } catch (_) {}
        }
      }
    } catch (e) {
      console.warn('[SyncService] Pull user_sync_snapshot failed:', e);
    }
  }

  /**
   * ローカルに蓄積されている全学習データ（アカウント、間違えた問題、単語進捗、履歴）をSupabaseへ一括プッシュ
   */
  static async pushAllLocalDataToCloud(config, user) {
    if (!config || !user || !config.supabaseUrl || !config.supabaseAnonKey) return;
    const url = this.cleanSupabaseUrl(config.supabaseUrl);
    const headers = {
      'apikey': config.supabaseAnonKey,
      'Authorization': `Bearer ${config.supabaseAnonKey}`,
      'Content-Type': 'application/json',
      'Prefer': 'resolution=merge-duplicates'
    };

    // 1. アカウント情報のUPSERT
    try {
      const accountBody = {
        id: user.id,
        username: user.username,
        display_name: user.displayName || user.username,
        salt: user.salt || '',
        password_hash: user.passwordHash || '',
        recovery_salt: user.recoverySalt || '',
        recovery_code_hash: user.recoveryCodeHash || '',
        last_login_at: new Date().toISOString()
      };
      await fetch(`${url}/rest/v1/user_accounts`, {
        method: 'POST',
        headers,
        body: JSON.stringify(accountBody)
      });
    } catch (e) {
      console.warn('[SyncService] Push user_accounts failed:', e);
    }

    // 2. 間違えた問題（全件）のUPSERT
    try {
      const mistakes = JSON.parse(localStorage.getItem('mongol_app_mistakes_v1') || '[]');
      if (Array.isArray(mistakes) && mistakes.length > 0) {
        for (let i = 0; i < mistakes.length; i += 50) {
          const chunk = mistakes.slice(i, i + 50).map(m => ({
            id: m.id || `m_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            user_id: user.id,
            question: m.question || '',
            correct_answer: m.correctAnswer || '',
            user_answer: m.userAnswer || '',
            type: m.type || 'word',
            category: m.category || '単語',
            explanation: m.explanation || '',
            wrong_count: m.wrongCount || 1,
            last_wrong_date: m.lastWrongDate || new Date().toISOString(),
            resolved: Boolean(m.resolved || ((m.consecutiveCorrect || 0) >= 3)),
            updated_at: new Date().toISOString()
          }));
          await fetch(`${url}/rest/v1/user_mistakes`, {
            method: 'POST',
            headers,
            body: JSON.stringify(chunk)
          });
        }
      }
    } catch (e) {
      console.warn('[SyncService] Push user_mistakes failed:', e);
    }

    // 3. 単語進捗（全件）のUPSERT
    try {
      const progMap = JSON.parse(localStorage.getItem('mongol_app_word_progress_v1') || '{}');
      const progList = Object.values(progMap);
      if (progList.length > 0) {
        for (let i = 0; i < progList.length; i += 50) {
          const chunk = progList.slice(i, i + 50).map(p => ({
            user_id: user.id,
            word_id: p.wordId || p.id,
            srs_level: p.srsLevel || 0,
            interval_days: p.intervalDays || 0,
            next_review_date: p.nextReviewDate || null,
            last_learned_at: p.lastLearnedAt || new Date().toISOString(),
            study_count: p.studyCount || 1,
            correct_count: p.correctCount || 0,
            wrong_count: p.wrongCount || 0,
            accuracy: p.accuracy || 0,
            updated_at: p.updatedAt || new Date().toISOString()
          }));
          await fetch(`${url}/rest/v1/user_word_progress`, {
            method: 'POST',
            headers,
            body: JSON.stringify(chunk)
          });
        }
      }
    } catch (e) {
      console.warn('[SyncService] Push user_word_progress failed:', e);
    }

    // 4. 学習履歴のUPSERT
    try {
      const history = JSON.parse(localStorage.getItem('mongol_app_history_v1') || '[]');
      if (Array.isArray(history) && history.length > 0) {
        const recentHistory = history.slice(-50);
        const chunk = recentHistory.map(h => ({
          id: h.id || `h_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          user_id: user.id,
          type: h.type || 'word',
          total: h.total || 0,
          correct: h.correct || 0,
          category: h.category || '',
          mode: h.mode || '',
          timestamp: h.timestamp || new Date().toISOString()
        }));
        await fetch(`${url}/rest/v1/user_history`, {
          method: 'POST',
          headers,
          body: JSON.stringify(chunk)
        });
      }
    } catch (e) {
      console.warn('[SyncService] Push user_history failed:', e);
    }

    // 5. 万能スナップショットのUPSERT（全学習データまるごと即時同期フォールバック）
    try {
      const rawVocabForSnap = JSON.parse(localStorage.getItem('mongol_app_vocabulary_v9') || '[]');
      const customVocabForSnap = Array.isArray(rawVocabForSnap)
        ? rawVocabForSnap.filter(v => v && v.id && String(v.id).startsWith('v_custom_'))
        : [];
      const fullSnapshot = {
        user_id: user.id,
        username: user.username,
        updated_at: new Date().toISOString(),
        payload: {
          account: user,
          mistakes: JSON.parse(localStorage.getItem('mongol_app_mistakes_v1') || '[]'),
          wordProgress: JSON.parse(localStorage.getItem('mongol_app_word_progress_v1') || '{}'),
          srsProgress: JSON.parse(localStorage.getItem('mongol_app_srs_progress_v1') || '{}'),
          gameStats: JSON.parse(localStorage.getItem('mongol_app_game_stats_v1') || '{}'),
          dailyStats: JSON.parse(localStorage.getItem('mongol_app_daily_stats_v1') || '{}'),
          mascot: JSON.parse(localStorage.getItem('mongol_app_penguin_mascot_v1') || '{}'),
          penguinMascot: JSON.parse(localStorage.getItem('mongol_app_penguin_mascot_v1') || '{}'),
          history: JSON.parse(localStorage.getItem('mongol_app_history_v1') || '[]'),
          addedLaterWords: JSON.parse(localStorage.getItem('mongol_app_added_later_words_v1') || '[]'),
          demotedToLaterWords: JSON.parse(localStorage.getItem('mongol_app_demoted_to_later_words_v1') || '[]'),
          urgentWords: JSON.parse(localStorage.getItem('mongol_app_urgent_words_v1') || '[]'),
          customVocabulary: customVocabForSnap
        }
      };
      await fetch(`${url}/rest/v1/user_sync_snapshot`, {
        method: 'POST',
        headers,
        body: JSON.stringify(fullSnapshot)
      });
      console.log('[SyncService] Successfully pushed full snapshot to Supabase.');
    } catch (e) {
      console.warn('[SyncService] Push user_sync_snapshot failed:', e);
    }
  }

  /**
   * Supabaseから指定アカウントまたは全アカウント情報を検索・取得してローカルにマージ
   */
  static async fetchAccountFromCloud(targetUsername = null) {
    const config = this.getConfig();
    if (!config || !config.supabaseUrl || !config.supabaseAnonKey) return null;
    const url = this.cleanSupabaseUrl(config.supabaseUrl);
    const headers = {
      'apikey': config.supabaseAnonKey,
      'Authorization': `Bearer ${config.supabaseAnonKey}`,
      'Accept': 'application/json'
    };

    try {
      let endpoint = `${url}/rest/v1/user_accounts?select=*`;
      if (targetUsername) {
        endpoint += `&username=ilike.${encodeURIComponent(targetUsername.trim())}`;
      }
      let rows = [];
      try {
        const res = await fetch(endpoint, { headers });
        if (res.ok) {
          rows = await res.json();
        }
      } catch (_) {}

      // user_accounts が空またはテーブル未存在の場合、user_sync_snapshot からもアカウントを自動抽出
      if (!Array.isArray(rows) || rows.length === 0) {
        try {
          let snapEndpoint = `${url}/rest/v1/user_sync_snapshot?select=*`;
          if (targetUsername) {
            snapEndpoint += `&username=ilike.${encodeURIComponent(targetUsername.trim())}`;
          }
          const snapRes = await fetch(snapEndpoint, { headers });
          if (snapRes.ok) {
            const snaps = await snapRes.json();
            if (Array.isArray(snaps) && snaps.length > 0) {
              const fromSnap = snaps.filter(s => s.payload && s.payload.account).map(s => s.payload.account);
              if (fromSnap.length > 0) {
                AuthService.mergeServerUsers(fromSnap);
                return fromSnap;
              }
            }
          }
        } catch (_) {}
        return null;
      }

      const matched = rows.map(r => ({
        id: r.id,
        username: r.username,
        displayName: r.display_name || r.username,
        salt: r.salt,
        passwordHash: r.password_hash,
        recoverySalt: r.recovery_salt,
        recoveryCodeHash: r.recovery_code_hash,
        recoveryUsed: r.recovery_used,
        createdAt: r.created_at,
        lastLoginAt: r.last_login_at
      }));

      // ローカルユーザーにマージ
      AuthService.mergeServerUsers(matched);
      return matched;
    } catch (e) {
      console.warn('[SyncService] fetchAccountFromCloud failed:', e);
      return null;
    }
  }
}
