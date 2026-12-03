// 間隔反復学習（Spaced Repetition System / 忘却曲線）エンジン
// SuperMemo SM-2 および FSRS (Free Spaced Repetition Scheduler) の原理に基づく実装

export class SrsService {
  // 復習間隔テーブル（日数）: 追加当日(0) -> 1日後 -> 3日後 -> 7日後 -> 14日後 -> 30日後 -> 60 -> 90 -> 180
  static INTERVALS = [0, 1, 3, 7, 14, 30, 60, 90, 180];

  // 習熟度ラベル定義
  static MASTERY_LEVELS = [
    { level: 0, label: '未学習', color: 'slate', badge: 'bg-slate-100 text-slate-600 border-slate-200' },
    { level: 1, label: '初見 (Lv.1)', color: 'amber', badge: 'bg-amber-50 text-amber-700 border-amber-200' },
    { level: 2, label: '基礎定着 (Lv.2)', color: 'amber', badge: 'bg-amber-100 text-amber-800 border-amber-300' },
    { level: 3, label: '定着中 (Lv.3)', color: 'sky', badge: 'bg-sky-50 text-sky-700 border-sky-200' },
    { level: 4, label: '記憶安定 (Lv.4)', color: 'sky', badge: 'bg-sky-100 text-sky-800 border-sky-300' },
    { level: 5, label: '長期記憶 (Lv.5)', color: 'emerald', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    { level: 6, label: '習得済 (Lv.6)', color: 'emerald', badge: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
    { level: 7, label: 'マスター (Lv.7)', color: 'purple', badge: 'bg-purple-100 text-purple-800 border-purple-300' }
  ];

  /**
   * ユーザーのローカルタイムゾーンでの YYYY-MM-DD 文字列を取得
   */
  static toLocalDateString(dateInput = null) {
    if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
      return dateInput.trim();
    }
    const d = dateInput ? new Date(dateInput) : new Date();
    if (isNaN(d.getTime())) {
      const now = new Date();
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    }
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * 今日のローカル日付文字列 (YYYY-MM-DD)
   */
  static getTodayString() {
    return this.toLocalDateString(new Date());
  }

  /**
   * 日付に日数を加算したローカル YYYY-MM-DD 文字列を取得（UTCズレを完全防止）
   */
  static addDays(dateStr, days) {
    let base;
    if (typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
      const [y, m, d] = dateStr.trim().split('-').map(Number);
      base = new Date(y, m - 1, d);
    } else if (dateStr) {
      base = new Date(dateStr);
      if (isNaN(base.getTime())) base = new Date();
    } else {
      base = new Date();
    }
    base.setDate(base.getDate() + (Number(days) || 0));
    const year = base.getFullYear();
    const month = String(base.getMonth() + 1).padStart(2, '0');
    const day = String(base.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * 表示用の日付フォーマット (例: 12/3)
   */
  static formatShortDate(dateInput) {
    if (!dateInput) return '—';
    const localStr = this.toLocalDateString(dateInput);
    const parts = localStr.split('-');
    if (parts.length !== 3) return localStr;
    return `${parseInt(parts[1], 10)}/${parseInt(parts[2], 10)}`;
  }

  /**
   * 単語のSRS進捗データを初期化または正規化（すべての履歴フィールドを安全に維持）
   */
  static normalizeProgress(prog = {}, wordId = '') {
    const safeProg = prog || {};
    return {
      wordId: safeProg.wordId || wordId,
      addedAt: safeProg.addedAt || null,                     // 追加日時 (ISO) - 一度設定したら変更しない
      lastLearnedAt: safeProg.lastLearnedAt || null,         // 最終学習日時 (ISO)
      lastCorrectAt: safeProg.lastCorrectAt || null,         // 最終正解日時 (ISO)
      lastWrongAt: safeProg.lastWrongAt || null,             // 最終不正解日時 (ISO)
      consecutiveCorrect: typeof safeProg.consecutiveCorrect === 'number' ? safeProg.consecutiveCorrect : 0,
      srsLevel: typeof safeProg.srsLevel === 'number' ? safeProg.srsLevel : 0,
      intervalDays: typeof safeProg.intervalDays === 'number' ? safeProg.intervalDays : 0,
      nextReviewDate: safeProg.nextReviewDate || null,       // ローカル 'YYYY-MM-DD'
      studyCount: typeof safeProg.studyCount === 'number' ? safeProg.studyCount : 0,
      correctCount: typeof safeProg.correctCount === 'number' ? safeProg.correctCount : 0,
      wrongCount: typeof safeProg.wrongCount === 'number' ? safeProg.wrongCount : 0,
      accuracy: typeof safeProg.accuracy === 'number' ? safeProg.accuracy : 0,
      hasEverBeenMistaken: Boolean(safeProg.hasEverBeenMistaken || (safeProg.wrongCount && safeProg.wrongCount > 0)),
      masteredUrgent: Boolean(safeProg.masteredUrgent),
      reviewHistory: Array.isArray(safeProg.reviewHistory) ? safeProg.reviewHistory.slice(-30) : [],
      lastAnswerId: safeProg.lastAnswerId || null,
      updatedAt: safeProg.updatedAt || new Date().toISOString()
    };
  }

  /**
   * 単語追加時の初期忘却曲線スケジュールを設定（追加当日を0日目として設定、既存履歴・追加日は維持）
   */
  static createInitialSchedule(existingProg = {}, wordId = '', addedAtIso = null) {
    const prog = this.normalizeProgress(existingProg, wordId);
    const nowIso = addedAtIso || new Date().toISOString();

    // 追加日が未設定の場合のみ記録（カテゴリー移動などで上書きしない）
    if (!prog.addedAt) {
      prog.addedAt = nowIso;
    }

    // 未学習かつ復習日未設定の場合は追加当日（0日目）を初回学習予定日に設定
    if (!prog.nextReviewDate) {
      prog.intervalDays = 0;
      prog.nextReviewDate = this.toLocalDateString(prog.addedAt);
    }

    prog.updatedAt = new Date().toISOString();
    return prog;
  }

  /**
   * 忘却リスク（0%〜100%）および記憶保持率（0%〜100%）、復習期限判定を計算
   * エビングハウスの忘却曲線近似式: R = e^(-t / S)
   */
  static calculateRetention(prog) {
    const today = this.getTodayString();

    if (!prog || !prog.lastLearnedAt || prog.srsLevel === 0) {
      const nextDate = prog && prog.nextReviewDate ? this.toLocalDateString(prog.nextReviewDate) : null;
      const isOverdue = Boolean(nextDate && nextDate < today);
      const isDue = nextDate ? nextDate <= today : true;
      return { retention: 0, forgettingRisk: 100, isDue, isOverdue, diffDays: 0, hasMistake: Boolean(prog && prog.wrongCount > 0) };
    }

    const last = new Date(prog.lastLearnedAt).getTime();
    const now = Date.now();
    const diffDays = Math.max(0, (now - last) / (1000 * 60 * 60 * 24));
    const interval = Math.max(1, prog.intervalDays || 1);

    // 一度でも間違えたことのある単語は忘却曲線に組み込み、減衰速度を速めて頻出復習化
    const hasMistake = Boolean((prog.wrongCount && prog.wrongCount > 0) || prog.hasEverBeenMistaken);
    const decayMultiplier = hasMistake ? 0.65 : 1.15;

    // 安定度 S に基づく保持率 R
    const r = Math.exp(-diffDays / (interval * decayMultiplier));
    const retention = Math.max(0, Math.min(100, Math.round(r * 100)));
    const forgettingRisk = Math.max(0, Math.min(100, 100 - retention));

    const nextDate = prog.nextReviewDate ? this.toLocalDateString(prog.nextReviewDate) : null;
    const isOverdue = Boolean(nextDate && nextDate < today);
    const isDueToday = Boolean(nextDate && nextDate === today);

    // 予定日到来/超過、または不正解歴ありで1日経過以上は復習期日として判定
    const isDue = Boolean(
      isOverdue ||
      isDueToday ||
      (hasMistake && diffDays >= 1 && prog.srsLevel < 6)
    );

    return { retention, forgettingRisk, isDue, isOverdue, diffDays: Math.round(diffDays), hasMistake };
  }

  /**
   * 解答結果に基づいてSRS進捗・連続正解数・復習スケジュールを更新
   * @param {Object} currentProg 既存の進捗データ
   * @param {boolean} isCorrect 正解したかどうか
   * @param {string} difficulty 'easy' | 'good' | 'hard' (デフォルト: good)
   * @param {Object} meta 追加メタ情報 { mode, answerId }
   */
  static processAnswer(currentProg, isCorrect, difficulty = 'good', meta = {}) {
    const prog = this.normalizeProgress(currentProg, currentProg?.wordId || '');
    const today = this.getTodayString();
    const nowIso = new Date().toISOString();

    if (!prog.addedAt) {
      prog.addedAt = nowIso;
    }

    prog.studyCount += 1;
    prog.lastLearnedAt = nowIso;
    prog.updatedAt = nowIso;
    if (meta && meta.answerId) {
      prog.lastAnswerId = meta.answerId;
    }

    if (isCorrect) {
      prog.correctCount += 1;
      prog.consecutiveCorrect = (prog.consecutiveCorrect || 0) + 1;
      prog.lastCorrectAt = nowIso;
      if (prog.consecutiveCorrect >= 3) {
        prog.masteredUrgent = true;
      }

      // 習熟レベルと復習間隔の更新（0->1日->3日->7日->14日->30日->60日->90日->180日）
      if (prog.srsLevel === 0) {
        prog.srsLevel = 1;
        prog.intervalDays = difficulty === 'easy' ? 3 : 1;
      } else {
        prog.srsLevel = Math.min(8, prog.srsLevel + 1);

        let multiplier = 2.0;
        if (difficulty === 'easy') multiplier = 2.5;
        if (difficulty === 'hard') multiplier = 1.4;

        // 誤答歴があっても3回連続正解を達成するまでは少し短めに復習、それ以降は標準忘却曲線に乗せる
        if ((prog.hasEverBeenMistaken || prog.wrongCount > 0) && prog.consecutiveCorrect < 3) {
          const mistakeIntervals = [0, 1, 2, 4, 7, 14, 30, 60, 90];
          prog.intervalDays = mistakeIntervals[Math.min(prog.srsLevel, mistakeIntervals.length - 1)];
        } else if (prog.srsLevel < this.INTERVALS.length) {
          prog.intervalDays = this.INTERVALS[prog.srsLevel];
          if (difficulty === 'easy' && prog.srsLevel >= 2) {
            prog.intervalDays = Math.round(prog.intervalDays * 1.3);
          } else if (difficulty === 'hard') {
            prog.intervalDays = Math.max(1, Math.round(prog.intervalDays * 0.7));
          }
        } else {
          prog.intervalDays = Math.round((prog.intervalDays || 60) * multiplier);
        }
      }

      prog.nextReviewDate = this.addDays(today, prog.intervalDays);
    } else {
      // 不正解の場合：連続正解数を0にリセットし、復習日を早めて最優先復習対象へ
      prog.wrongCount += 1;
      prog.hasEverBeenMistaken = true;
      prog.consecutiveCorrect = 0;
      prog.lastWrongAt = nowIso;

      // 習熟レベル・復習間隔の短縮（過去の累計履歴・追加日は一切消去しない）
      prog.srsLevel = Math.max(1, Math.floor(prog.srsLevel / 2));
      prog.intervalDays = 0; // 即時・当日再復習
      prog.nextReviewDate = today;
    }

    const total = prog.correctCount + prog.wrongCount;
    prog.accuracy = total > 0 ? Math.round((prog.correctCount / total) * 100) : 0;

    // 復習履歴を追加（直近30件を保持）
    prog.reviewHistory = Array.isArray(prog.reviewHistory) ? prog.reviewHistory : [];
    prog.reviewHistory.push({
      at: nowIso,
      isCorrect: Boolean(isCorrect),
      mode: (meta && meta.mode) || 'study',
      srsLevel: prog.srsLevel,
      intervalDays: prog.intervalDays,
      consecutiveCorrect: prog.consecutiveCorrect
    });
    if (prog.reviewHistory.length > 30) {
      prog.reviewHistory = prog.reviewHistory.slice(-30);
    }

    return prog;
  }

  /**
   * 習熟度メタデータを取得
   */
  static getMasteryMeta(srsLevel = 0) {
    const idx = Math.min(this.MASTERY_LEVELS.length - 1, Math.max(0, srsLevel));
    return this.MASTERY_LEVELS[idx];
  }

  /**
   * 復習予定単語の判定
   */
  static isDueForReview(prog) {
    if (!prog) return false;
    const today = this.getTodayString();
    if (!prog.nextReviewDate) return prog.srsLevel > 0;
    return this.toLocalDateString(prog.nextReviewDate) <= today;
  }

  /**
   * 高忘却リスク単語の判定（忘却リスク >= 60%）
   */
  static isHighRisk(prog) {
    if (!prog || prog.srsLevel === 0) return false;
    const stat = this.calculateRetention(prog);
    return stat.forgettingRisk >= 60;
  }
}
