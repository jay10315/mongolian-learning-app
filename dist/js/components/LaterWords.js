// 単語カテゴリー総合管理コンポーネント（⚡ すぐ覚える / 📚 覚える / ⏳ あとで覚える）
// 一括選択・ランダム30語追加・3回連続正解の自動習得進捗・忘却曲線スケジュール表示に対応
import { StorageService } from '../services/storage.js';
import { SpeechService } from '../services/speech.js';
import { SrsService } from '../services/srs.js';
import { SoundEffects } from '../utils/helpers.js';

export class LaterWordsComponent {
  static currentMode = 'later'; // 'urgent' (すぐ覚える) | 'active' (覚える) | 'later' (あとで覚える)
  static searchTerm = '';
  static selectedPos = 'all';
  static selectedStatus = 'all';
  static sortOrder = 'default';
  static selectedWordIds = new Set();
  static displayLimit = 80;
  static lastAddedNotice = '';

  static render(container, onNavigate, options = {}) {
    if (!container) return;
    this._container = container;
    this._onNavigate = onNavigate;

    if (options && options.mode) {
      this.currentMode = options.mode;
      this.selectedWordIds.clear();
      this.displayLimit = 80;
      this.lastAddedNotice = '';
    }

    const urgentWords = StorageService.getUrgentWords ? StorageService.getUrgentWords() : [];
    const nowWords = StorageService.getNowWords ? StorageService.getNowWords() : [];
    const laterWords = StorageService.getLaterWords ? StorageService.getLaterWords() : [];
    const overdueCount = [...urgentWords, ...nowWords].filter(w => w.isOverdue).length;

    const urgentCount = urgentWords.length;
    const nowCount = nowWords.length;
    const laterCount = laterWords.length;

    const isUrgentMode = (this.currentMode === 'urgent');
    const isActiveMode = (this.currentMode === 'active');
    const isLaterMode = (!isUrgentMode && !isActiveMode);

    container.innerHTML = `
      <div class="animate-fade-in space-y-4 max-w-5xl mx-auto px-3 sm:px-4 py-4 sm:py-6">
        
        <!-- 3カテゴリー切替タブ（⚡ すぐ覚える / 📚 覚える / ⏳ あとで覚える） -->
        <div class="grid grid-cols-3 gap-1.5 p-1.5 bg-slate-200/80 dark:bg-slate-800 rounded-2xl max-w-2xl mx-auto shadow-inner">
          <button type="button" id="tab-mode-urgent" class="py-2.5 px-2 sm:px-3 rounded-xl text-[11px] sm:text-xs font-black transition-all flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 cursor-pointer ${
            isUrgentMode
              ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 shadow-sm ring-1 ring-amber-300'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }">
            <span>⚡ すぐ覚える</span>
            <span class="text-[10px] py-0.5 px-2 rounded-full font-bold ${
              isUrgentMode ? 'bg-amber-100 text-amber-800' : 'bg-slate-300/60 text-slate-700'
            }" id="badge-count-urgent">${urgentCount}語</span>
          </button>

          <button type="button" id="tab-mode-active" class="py-2.5 px-2 sm:px-3 rounded-xl text-[11px] sm:text-xs font-black transition-all flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 cursor-pointer ${
            isActiveMode 
              ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm ring-1 ring-emerald-300' 
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }">
            <span>📚 覚える</span>
            <span class="text-[10px] py-0.5 px-2 rounded-full font-bold ${
              isActiveMode ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-300/60 text-slate-700'
            }" id="badge-count-now">${nowCount}語</span>
          </button>
          
          <button type="button" id="tab-mode-later" class="py-2.5 px-2 sm:px-3 rounded-xl text-[11px] sm:text-xs font-black transition-all flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 cursor-pointer ${
            isLaterMode 
              ? 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 shadow-sm ring-1 ring-slate-300' 
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }">
            <span>⏳ あとで覚える</span>
            <span class="text-[10px] py-0.5 px-2 rounded-full font-bold ${
              isLaterMode ? 'bg-slate-200 text-slate-800' : 'bg-slate-300/60 text-slate-700'
            }" id="badge-count-later">${laterCount}語</span>
          </button>
        </div>

        <!-- ヘッダーバナー -->
        <div class="rounded-3xl p-4 sm:p-6 text-white shadow-lg relative overflow-hidden transition-all ${
          isUrgentMode
            ? 'bg-gradient-to-r from-amber-500 via-orange-600 to-rose-600'
            : (isActiveMode
                ? 'bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700'
                : 'bg-gradient-to-r from-slate-700 via-slate-800 to-slate-900')
        }">
          <div class="absolute -right-10 -bottom-10 w-44 h-44 bg-white/10 rounded-full blur-2xl pointer-events-none"></div>

          <div class="relative z-10 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="flex items-center gap-3">
                <span class="text-3xl sm:text-4xl">${isUrgentMode ? '⚡' : (isActiveMode ? '📚' : '⏳')}</span>
                <div>
                  <h2 class="text-lg sm:text-2xl font-black tracking-wide leading-tight flex flex-wrap items-center gap-2">
                    <span>${isUrgentMode ? 'すぐ覚える単語（新規・最優先）' : (isActiveMode ? '覚える単語（習得済・長期復習）' : 'あとで覚える単語（保管庫）')}</span>
                  </h2>
                  <p class="text-xs text-white/90 mt-0.5">
                    ${isUrgentMode
                      ? '新しく追加した単語は自動的にここへ入ります。全学習モード共通で3回連続正解すると「覚える」へ自動移動します。'
                      : (isActiveMode
                          ? '3回連続正解で習得した単語や教材の基本単語です。習得後も忘却曲線に基づいて長期的に復習出題されます。'
                          : '現在はテスト対象外です。4つの方法で「すぐ覚える」に追加すると即座に学習と忘却曲線がスタートします。')}
                  </p>
                </div>
              </div>

              <div class="flex items-center gap-2">
                ${isUrgentMode && urgentCount > 0 ? `
                  <button type="button" id="btn-test-urgent-now" class="px-3.5 py-2 bg-white text-orange-700 hover:bg-amber-50 rounded-xl text-xs font-black transition-all shadow-xs cursor-pointer">
                    🎯 すぐ覚えるテスト (${urgentCount}語)
                  </button>
                ` : ''}
                <button type="button" id="btn-back-home" class="px-3.5 py-2 bg-white/15 hover:bg-white/25 border border-white/30 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-xs cursor-pointer">
                  <span>🏠</span>
                  <span>ホームへ</span>
                </button>
              </div>
            </div>

            <!-- 3カテゴリー ＆ 忘却曲線サマリー -->
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              <div class="bg-black/20 backdrop-blur-xs rounded-2xl p-2.5 border border-white/15">
                <div class="text-[10px] text-white/80 font-bold">⚡ すぐ覚える（0〜2/3）</div>
                <div class="text-base sm:text-lg font-black text-amber-300" id="stat-urgent-count">${urgentCount}<span class="text-xs font-normal ml-0.5 text-white">語</span></div>
                <div class="text-[10px] text-white/80">テスト出題中・3連続で卒業</div>
              </div>

              <div class="bg-black/20 backdrop-blur-xs rounded-2xl p-2.5 border border-white/15">
                <div class="text-[10px] text-white/80 font-bold">📚 覚える（習得・長期復習）</div>
                <div class="text-base sm:text-lg font-black text-emerald-300" id="stat-now-count">${nowCount}<span class="text-xs font-normal ml-0.5 text-white">語</span></div>
                <div class="text-[10px] text-white/80">テスト出題中・忘却曲線継続</div>
              </div>

              <div class="bg-black/20 backdrop-blur-xs rounded-2xl p-2.5 border border-white/15">
                <div class="text-[10px] text-white/80 font-bold">⏳ あとで覚える</div>
                <div class="text-base sm:text-lg font-black text-white" id="stat-later-count">${laterCount}<span class="text-xs font-normal ml-0.5">語</span></div>
                <div class="text-[10px] text-white/75">今は出題しない単語</div>
              </div>

              <div class="bg-black/20 backdrop-blur-xs rounded-2xl p-2.5 border border-white/15">
                <div class="text-[10px] text-white/80 font-bold">⚠️ 復習期限到来/超過</div>
                <div class="text-base sm:text-lg font-black ${overdueCount > 0 ? 'text-rose-300' : 'text-white'}">${overdueCount}<span class="text-xs font-normal ml-0.5 text-white">語</span></div>
                <div class="text-[10px] text-white/80">次回テストで優先出題</div>
              </div>
            </div>
          </div>
        </div>

        <!-- 4つの追加方法アクションバー（「あとで覚える」モード時に表示） -->
        ${isLaterMode ? `
          <div id="bulk-add-toolbar" class="bg-gradient-to-br from-amber-50 to-orange-50 dark:from-slate-900 dark:to-slate-800 rounded-2xl p-4 border-2 border-amber-300 dark:border-amber-700 shadow-sm space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 class="text-xs sm:text-sm font-black text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                  <span>🚀</span> 4つの追加方法（「すぐ覚える」へ一括・選択追加）
                </h3>
                <p class="text-[11px] text-amber-800 dark:text-amber-300">
                  追加した単語は自動的に「⚡ すぐ覚える」に登録され、追加日時を起点に忘却曲線が設定されます（重複登録は自動スキップ）。
                </p>
              </div>
              <div class="text-xs font-black bg-white dark:bg-slate-950 px-3 py-1.5 rounded-xl border border-amber-300 text-amber-900 dark:text-amber-200 shadow-2xs">
                選択中: <span id="label-selected-count" class="text-orange-600 font-black">${this.selectedWordIds.size}</span> 語
              </div>
            </div>

            <!-- 4つのアクションボタン群 -->
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              <button type="button" id="btn-add-all-filtered" class="py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-xs shadow-xs transition active:scale-98 flex items-center justify-center gap-1.5 cursor-pointer">
                <span>①</span>
                <span>すべての単語を追加</span>
              </button>

              <button type="button" id="btn-add-random-30" class="py-2.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white font-black rounded-xl text-xs shadow-xs transition active:scale-98 flex items-center justify-center gap-1.5 cursor-pointer">
                <span>②</span>
                <span>🎲 30個ランダムに追加</span>
              </button>

              <button type="button" id="btn-add-selected-words" class="py-2.5 px-3 ${this.selectedWordIds.size > 0 ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-xs' : 'bg-slate-200 text-slate-500 cursor-not-allowed'} font-black rounded-xl text-xs transition active:scale-98 flex items-center justify-center gap-1.5 cursor-pointer" ${this.selectedWordIds.size === 0 ? 'disabled' : ''}>
                <span>③</span>
                <span>選択した単語を追加 (<span id="btn-selected-count">${this.selectedWordIds.size}</span>)</span>
              </button>

              <div class="flex gap-1.5">
                <button type="button" id="btn-select-all-visible" class="flex-1 py-2.5 px-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold rounded-xl text-[11px] transition cursor-pointer">
                  ☑️ すべて選択
                </button>
                <button type="button" id="btn-deselect-all" class="flex-1 py-2.5 px-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold rounded-xl text-[11px] transition cursor-pointer">
                  ⬜ 選択解除
                </button>
              </div>
            </div>

            <div class="text-[11px] text-amber-900/90 dark:text-amber-300 flex items-center gap-1.5">
              <span>④</span>
              <span>ひとつだけ追加したい場合は、下の各単語カードの<strong>「＋ すぐ覚えるに追加」</strong>を押してください（一覧に留まり連続操作できます）。</span>
            </div>

            <div id="bulk-add-feedback" class="${this.lastAddedNotice ? '' : 'hidden'} p-2.5 rounded-xl bg-emerald-100 border border-emerald-300 text-emerald-950 text-xs font-black flex items-center justify-between">
              <span id="bulk-add-feedback-text">${this.lastAddedNotice}</span>
              <button type="button" id="btn-dismiss-notice" class="text-emerald-700 hover:text-emerald-950 font-bold text-xs cursor-pointer">✕</button>
            </div>
          </div>
        ` : ''}

        <!-- コントロールバー（検索・フィルター・並び替え） -->
        <div class="bg-white dark:bg-slate-900 rounded-2xl p-3.5 sm:p-4 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
          <div class="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            
            <div class="sm:col-span-5 relative">
              <span class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">🔍</span>
              <input type="text" id="input-search-later" placeholder="モンゴル語・日本語で検索..." value="${this.searchTerm}" class="w-full pl-9 pr-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:outline-hidden focus:border-emerald-500 text-slate-800 dark:text-slate-100 font-medium">
            </div>

            <div class="sm:col-span-2">
              <select id="select-pos-later" class="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:outline-hidden focus:border-emerald-500 text-slate-800 dark:text-slate-100 font-bold">
                <option value="all">品詞: すべて</option>
                <option value="verb" ${this.selectedPos === 'verb' ? 'selected' : ''}>動詞</option>
                <option value="noun" ${this.selectedPos === 'noun' ? 'selected' : ''}>名詞</option>
                <option value="adj" ${this.selectedPos === 'adj' ? 'selected' : ''}>形容詞</option>
                <option value="adv" ${this.selectedPos === 'adv' ? 'selected' : ''}>副詞</option>
                <option value="other" ${this.selectedPos === 'other' ? 'selected' : ''}>その他</option>
              </select>
            </div>

            <div class="sm:col-span-3">
              <select id="select-status-later" class="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:outline-hidden focus:border-emerald-500 text-slate-800 dark:text-slate-100 font-bold">
                ${isLaterMode ? `
                  <option value="all" ${this.selectedStatus === 'all' ? 'selected' : ''}>分類: すべて</option>
                  <option value="unlisted" ${this.selectedStatus === 'unlisted' ? 'selected' : ''}>教材未登場</option>
                  <option value="demoted" ${this.selectedStatus === 'demoted' ? 'selected' : ''}>退避した単語</option>
                ` : `
                  <option value="all" ${this.selectedStatus === 'all' ? 'selected' : ''}>状態: すべて</option>
                  <option value="overdue" ${this.selectedStatus === 'overdue' ? 'selected' : ''}>⚠️ 復習期限超過</option>
                  <option value="due" ${this.selectedStatus === 'due' ? 'selected' : ''}>🔔 本日復習予定</option>
                  <option value="new_added" ${this.selectedStatus === 'new_added' ? 'selected' : ''}>🆕 新規追加 (48h)</option>
                  <option value="unlearned" ${this.selectedStatus === 'unlearned' ? 'selected' : ''}>未学習 (0/3)</option>
                  <option value="mastered" ${this.selectedStatus === 'mastered' ? 'selected' : ''}>✅ 習得済み</option>
                `}
              </select>
            </div>

            <div class="sm:col-span-2">
              <select id="select-sort-later" class="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:outline-hidden focus:border-emerald-500 text-slate-800 dark:text-slate-100 font-bold">
                <option value="default" ${this.sortOrder === 'default' ? 'selected' : ''}>標準順</option>
                <option value="overdue_first" ${this.sortOrder === 'overdue_first' ? 'selected' : ''}>期限超過・復習優先</option>
                <option value="added_desc" ${this.sortOrder === 'added_desc' ? 'selected' : ''}>追加日が新しい順</option>
                <option value="streak_desc" ${this.sortOrder === 'streak_desc' ? 'selected' : ''}>連続正解が多い順</option>
                <option value="ja_asc" ${this.sortOrder === 'ja_asc' ? 'selected' : ''}>日本語順</option>
                <option value="mn_asc" ${this.sortOrder === 'mn_asc' ? 'selected' : ''}>モンゴル語順</option>
                <option value="risk" ${this.sortOrder === 'risk' ? 'selected' : ''}>忘却リスク順</option>
              </select>
            </div>

          </div>

          <div class="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
            <span id="label-filtered-count">表示中: 読み込み中...</span>
            <span class="text-[11px]">カテゴリー移動しても追加日・学習履歴は引き継がれます</span>
          </div>
        </div>

        <!-- 単語カード一覧コンテナ -->
        <div id="later-words-list" class="grid grid-cols-1 md:grid-cols-2 gap-3.5"></div>

        <!-- ページネーション -->
        <div id="later-words-pagination" class="text-center pt-2 hidden">
          <button type="button" id="btn-show-more-words" class="px-6 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold rounded-xl text-xs transition cursor-pointer">
            さらに表示する ↓
          </button>
        </div>

      </div>
    `;

    // タブ切替
    container.querySelector('#tab-mode-urgent')?.addEventListener('click', () => {
      this.currentMode = 'urgent';
      this.selectedStatus = 'all';
      this.selectedWordIds.clear();
      this.displayLimit = 80;
      this.render(container, onNavigate);
    });

    container.querySelector('#tab-mode-active')?.addEventListener('click', () => {
      this.currentMode = 'active';
      this.selectedStatus = 'all';
      this.selectedWordIds.clear();
      this.displayLimit = 80;
      this.render(container, onNavigate);
    });

    container.querySelector('#tab-mode-later')?.addEventListener('click', () => {
      this.currentMode = 'later';
      this.selectedStatus = 'all';
      this.selectedWordIds.clear();
      this.displayLimit = 80;
      this.render(container, onNavigate);
    });

    container.querySelector('#btn-back-home')?.addEventListener('click', () => {
      if (onNavigate) onNavigate('home');
    });

    container.querySelector('#btn-test-urgent-now')?.addEventListener('click', () => {
      if (onNavigate) onNavigate('word_test', { filter: 'urgent', autoStart: true, count: 'all' });
    });

    // 検索・フィルター
    container.querySelector('#input-search-later')?.addEventListener('input', (e) => {
      this.searchTerm = e.target.value;
      this.displayLimit = 80;
      this.renderList(container);
    });

    container.querySelector('#select-pos-later')?.addEventListener('change', (e) => {
      this.selectedPos = e.target.value;
      this.displayLimit = 80;
      this.renderList(container);
    });

    container.querySelector('#select-status-later')?.addEventListener('change', (e) => {
      this.selectedStatus = e.target.value;
      this.displayLimit = 80;
      this.renderList(container);
    });

    container.querySelector('#select-sort-later')?.addEventListener('change', (e) => {
      this.sortOrder = e.target.value;
      this.renderList(container);
    });

    container.querySelector('#btn-dismiss-notice')?.addEventListener('click', () => {
      this.lastAddedNotice = '';
      const box = container.querySelector('#bulk-add-feedback');
      if (box) box.classList.add('hidden');
    });

    // 4つの追加方法イベント
    container.querySelector('#btn-add-all-filtered')?.addEventListener('click', () => {
      const filtered = this.getFilteredWords();
      if (filtered.length === 0) {
        this.showToast('追加できる単語がありません。');
        return;
      }
      if (filtered.length > 50 && !confirm(`現在表示条件に一致する ${filtered.length}語 をすべて「⚡ すぐ覚える」に追加しますか？`)) {
        return;
      }
      const res = StorageService.addWordsToUrgent(filtered.map(w => w.id));
      this.handleBulkAddResult(container, res, 'すべての表示対象単語');
    });

    container.querySelector('#btn-add-random-30')?.addEventListener('click', () => {
      const filtered = this.getFilteredWords();
      if (filtered.length === 0) {
        this.showToast('追加可能な単語がありません（すでに追加済みか、一致する単語がありません）。');
        return;
      }
      // ランダムに最大30個抽出（重複なし）
      const pool = [...filtered];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      const picked = pool.slice(0, Math.min(30, pool.length));
      const res = StorageService.addWordsToUrgent(picked.map(w => w.id));
      this.handleBulkAddResult(container, res, `ランダム ${picked.length}個`);
    });

    container.querySelector('#btn-add-selected-words')?.addEventListener('click', () => {
      const ids = Array.from(this.selectedWordIds);
      if (ids.length === 0) return;
      const res = StorageService.addWordsToUrgent(ids);
      this.selectedWordIds.clear();
      this.handleBulkAddResult(container, res, '選択した単語');
    });

    container.querySelector('#btn-select-all-visible')?.addEventListener('click', () => {
      const filtered = this.getFilteredWords();
      filtered.forEach(w => this.selectedWordIds.add(w.id));
      this.updateSelectionUI(container);
      this.renderList(container);
    });

    container.querySelector('#btn-deselect-all')?.addEventListener('click', () => {
      this.selectedWordIds.clear();
      this.updateSelectionUI(container);
      this.renderList(container);
    });

    container.querySelector('#btn-show-more-words')?.addEventListener('click', () => {
      this.displayLimit += 100;
      this.renderList(container);
    });

    this.renderList(container);
  }

  static handleBulkAddResult(container, res, label) {
    if (typeof SoundEffects !== 'undefined' && SoundEffects.playSuccess && res.addedCount > 0) {
      try { SoundEffects.playSuccess(); } catch (_) {}
    }
    const msg = res.addedCount > 0
      ? `✅ ${res.addedCount}語を「⚡ すぐ覚える」に追加しました！（追加日時を記録${res.skippedCount > 0 ? ` / 重複 ${res.skippedCount}語スキップ` : ''}）`
      : `ℹ️ 追加対象はすべて登録済みのため追加されませんでした（重複スキップ: ${res.skippedCount}語）`;
    this.lastAddedNotice = msg;
    const box = container.querySelector('#bulk-add-feedback');
    const txt = container.querySelector('#bulk-add-feedback-text');
    if (box && txt) {
      txt.textContent = msg;
      box.classList.remove('hidden');
    }
    this.showToast(msg);
    this.updateSelectionUI(container);
    this.updateHeaderStats(container);
    this.renderList(container);
  }

  static updateSelectionUI(container) {
    const cnt = this.selectedWordIds.size;
    const lbl = container.querySelector('#label-selected-count');
    if (lbl) lbl.textContent = String(cnt);
    const btnCnt = container.querySelector('#btn-selected-count');
    if (btnCnt) btnCnt.textContent = String(cnt);
    const addSelBtn = container.querySelector('#btn-add-selected-words');
    if (addSelBtn) {
      if (cnt > 0) {
        addSelBtn.disabled = false;
        addSelBtn.className = 'py-2.5 px-3 bg-amber-600 hover:bg-amber-700 text-white shadow-xs font-black rounded-xl text-xs transition active:scale-98 flex items-center justify-center gap-1.5 cursor-pointer';
      } else {
        addSelBtn.disabled = true;
        addSelBtn.className = 'py-2.5 px-3 bg-slate-200 text-slate-500 cursor-not-allowed font-black rounded-xl text-xs transition active:scale-98 flex items-center justify-center gap-1.5';
      }
    }
  }

  static getFilteredWords() {
    let words = [];
    if (this.currentMode === 'urgent') {
      words = StorageService.getUrgentWords ? StorageService.getUrgentWords() : [];
    } else if (this.currentMode === 'active') {
      words = StorageService.getNowWords ? StorageService.getNowWords() : StorageService.getVocabulary();
    } else {
      words = StorageService.getLaterWords ? StorageService.getLaterWords() : [];
    }

    if (this.searchTerm && this.searchTerm.trim()) {
      const q = this.searchTerm.trim().toLowerCase();
      words = words.filter(w =>
        (w.mongolian && w.mongolian.toLowerCase().includes(q)) ||
        (w.japanese && w.japanese.toLowerCase().includes(q)) ||
        (w.dictForm && w.dictForm.toLowerCase().includes(q)) ||
        (w.stem && w.stem.toLowerCase().includes(q)) ||
        (w.pos && w.pos.toLowerCase().includes(q))
      );
    }

    if (this.selectedPos !== 'all') {
      words = words.filter(w => {
        const p = w.pos || '';
        if (this.selectedPos === 'verb') return w.isVerb || p.includes('動詞');
        if (this.selectedPos === 'noun') return p.includes('名詞');
        if (this.selectedPos === 'adj') return p.includes('形容詞');
        if (this.selectedPos === 'adv') return p.includes('副詞');
        if (this.selectedPos === 'other') return !p.includes('動詞') && !p.includes('名詞') && !p.includes('形容詞') && !p.includes('副詞');
        return true;
      });
    }

    if (this.selectedStatus !== 'all') {
      if (this.currentMode === 'later') {
        if (this.selectedStatus === 'demoted') words = words.filter(w => w.isDemotedToLater);
        else if (this.selectedStatus === 'unlisted') words = words.filter(w => !w.isDemotedToLater && w.textbookStatus === 'later');
      } else {
        if (this.selectedStatus === 'overdue') words = words.filter(w => w.isOverdue);
        else if (this.selectedStatus === 'due') words = words.filter(w => w.isDue);
        else if (this.selectedStatus === 'new_added') words = words.filter(w => w.isNewlyAdded);
        else if (this.selectedStatus === 'unlearned') words = words.filter(w => (w.consecutiveCorrect || 0) === 0 && (w.srsLevel || 0) === 0);
        else if (this.selectedStatus === 'mastered') words = words.filter(w => w.isMastered || w.srsLevel >= 3);
      }
    }

    if (this.sortOrder === 'overdue_first') {
      words.sort((a, b) => (b.isOverdue ? 2 : (b.isDue ? 1 : 0)) - (a.isOverdue ? 2 : (a.isDue ? 1 : 0)));
    } else if (this.sortOrder === 'added_desc') {
      words.sort((a, b) => new Date(b.addedAt || 0).getTime() - new Date(a.addedAt || 0).getTime());
    } else if (this.sortOrder === 'streak_desc') {
      words.sort((a, b) => (b.consecutiveCorrect || 0) - (a.consecutiveCorrect || 0));
    } else if (this.sortOrder === 'ja_asc') {
      words.sort((a, b) => (a.japanese || '').localeCompare(b.japanese || '', 'ja'));
    } else if (this.sortOrder === 'mn_asc') {
      words.sort((a, b) => (a.mongolian || '').localeCompare(b.mongolian || ''));
    } else if (this.sortOrder === 'risk') {
      words.sort((a, b) => (b.forgettingRisk || 0) - (a.forgettingRisk || 0));
    }

    return words;
  }

  static renderList(container) {
    const listContainer = container.querySelector('#later-words-list');
    const countLabel = container.querySelector('#label-filtered-count');
    const pagBox = container.querySelector('#later-words-pagination');
    if (!listContainer) return;

    const isUrgentMode = (this.currentMode === 'urgent');
    const isActiveMode = (this.currentMode === 'active');
    const isLaterMode = (!isUrgentMode && !isActiveMode);

    const words = this.getFilteredWords();
    const totalInTab = isUrgentMode
      ? (StorageService.getUrgentWords ? StorageService.getUrgentWords().length : 0)
      : (isActiveMode
          ? (StorageService.getNowWords ? StorageService.getNowWords().length : 0)
          : (StorageService.getLaterWords ? StorageService.getLaterWords().length : 0));

    const visibleWords = words.slice(0, this.displayLimit);

    if (countLabel) {
      countLabel.textContent = `表示中: ${visibleWords.length}件 / 条件一致: ${words.length}件（タブ総数: ${totalInTab}件）`;
    }

    if (pagBox) {
      if (words.length > this.displayLimit) {
        pagBox.classList.remove('hidden');
        const btnMore = pagBox.querySelector('#btn-show-more-words');
        if (btnMore) btnMore.textContent = `さらに表示する（残り ${words.length - this.displayLimit}件） ↓`;
      } else {
        pagBox.classList.add('hidden');
      }
    }

    if (words.length === 0) {
      listContainer.className = 'col-span-full py-12 text-center text-slate-400 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800';
      listContainer.innerHTML = `
        <div class="text-4xl mb-2">${isUrgentMode ? '🎉' : '🔍'}</div>
        <p class="font-bold text-sm text-slate-600 dark:text-slate-300">
          ${isUrgentMode ? '現在「すぐ覚える」に学習待ちの単語はありません' : '条件に一致する単語が見つかりませんでした'}
        </p>
        <p class="text-xs text-slate-400 mt-1">
          ${isUrgentMode ? '「あとで覚える」や教材管理から新しい単語を追加すると、ここに自動登録されます。' : '検索キーワードやフィルターを変更してください'}
        </p>
      `;
      return;
    }

    const todayStr = SrsService.getTodayString();

    listContainer.className = 'grid grid-cols-1 md:grid-cols-2 gap-3.5';
    listContainer.innerHTML = visibleWords.map(w => {
      const isVerb = Boolean(w.isVerb || (w.pos && w.pos.includes('動詞')));
      const srsLevel = w.srsLevel || 0;
      const streak = w.consecutiveCorrect || 0;
      const streakCapped = Math.min(3, streak);
      const isSelected = this.selectedWordIds.has(w.id);

      const catBadge = w.learningTarget === 'urgent'
        ? '<span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300">⚡ すぐ覚える</span>'
        : (w.learningTarget === 'later'
            ? '<span class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-300">⏳ あとで覚える</span>'
            : '<span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-emerald-100 text-emerald-900 border border-emerald-300">📚 覚える</span>');

      const masteryStatusBadge = w.isMastered
        ? '<span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-purple-100 text-purple-800 border border-purple-200">✅ 習得済み</span>'
        : (w.learningTarget === 'urgent'
            ? `<span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-orange-100 text-orange-800 border border-orange-200">🔥 習得中 ${streakCapped}/3</span>`
            : `<span class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-600">Lv.${srsLevel} ${w.masteryLabel || '未学習'}</span>`);

      const dueBadge = (w.learningTarget !== 'later' && w.isOverdue)
        ? '<span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-300">⚠️ 期限超過</span>'
        : ((w.learningTarget !== 'later' && w.nextReviewDate === todayStr)
            ? '<span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-sky-100 text-sky-800 border border-sky-300">🔔 今日復習</span>'
            : '');

      const newBadge = w.isNewlyAdded
        ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-black bg-pink-100 text-pink-800 border border-pink-200">🆕 NEW</span>'
        : '';

      const addedDateStr = w.addedAt ? SrsService.formatShortDate(w.addedAt) : '—';
      const lastLearnedStr = w.lastLearnedAt ? SrsService.formatShortDate(w.lastLearnedAt) : '未学習';
      const nextReviewStr = w.nextReviewDate ? SrsService.formatShortDate(w.nextReviewDate) : '—';

      return `
        <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 border-2 transition-all ${
          isLaterMode && isSelected
            ? 'border-amber-500 bg-amber-50/40 dark:bg-amber-950/20 shadow-md'
            : (w.isOverdue && !isLaterMode
                ? 'border-rose-200 hover:border-rose-300 shadow-2xs'
                : 'border-slate-200 dark:border-slate-800 hover:border-emerald-300 shadow-2xs')
        } flex flex-col justify-between space-y-3">
          
          <div class="space-y-2">
            <!-- 上段: チェックボックス(あとで覚える) + モンゴル語 + 音声 + カテゴリー/習得バッジ -->
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                ${isLaterMode ? `
                  <label class="inline-flex items-center cursor-pointer shrink-0 p-1 -ml-1 rounded-lg hover:bg-amber-100/70">
                    <input type="checkbox" class="chk-word-select w-4 h-4 accent-amber-600 rounded cursor-pointer" data-id="${w.id}" ${isSelected ? 'checked' : ''}>
                  </label>
                ` : ''}
                <span class="cyrillic-text font-black text-lg text-slate-900 dark:text-white leading-tight truncate">
                  ${w.mongolian}
                </span>
                <button type="button" class="btn-play-audio text-slate-400 hover:text-emerald-600 p-1 rounded-lg transition-colors cursor-pointer text-base shrink-0" data-word="${w.mongolian}" title="音声を聴く">
                  🔊
                </button>
              </div>

              <div class="flex flex-wrap items-center justify-end gap-1 shrink-0">
                ${newBadge}
                ${dueBadge}
                ${catBadge}
                ${masteryStatusBadge}
              </div>
            </div>

            <!-- 日本語訳 ＆ 品詞 -->
            <div class="flex items-center justify-between gap-2">
              <div class="text-sm font-black text-slate-800 dark:text-slate-100">
                ${w.japanese}
              </div>
              <span class="px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                isVerb ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-100 text-slate-600'
              }">
                ${w.pos || '単語'}
              </span>
            </div>

            <!-- 動詞情報 -->
            ${isVerb ? `
              <div class="bg-indigo-50/60 dark:bg-indigo-950/30 rounded-xl px-2.5 py-1.5 border border-indigo-100 text-[11px] flex flex-wrap gap-3">
                <span><span class="text-slate-400">語幹:</span> <strong class="cyrillic-text text-indigo-950 dark:text-indigo-200">${w.stem || '-'}</strong></span>
                <span><span class="text-slate-400">辞書形:</span> <strong class="cyrillic-text text-indigo-950 dark:text-indigo-200">${w.dictForm || w.mongolian}</strong></span>
              </div>
            ` : ''}

            <!-- 3回連続正解プログレスバー ＆ 学習メトリクス -->
            <div class="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-2.5 border border-slate-100 dark:border-slate-800 space-y-1.5 text-[11px]">
              <div class="flex items-center justify-between">
                <span class="font-bold text-slate-600 dark:text-slate-300">連続正解（3回で習得）: <strong class="text-slate-900 dark:text-white">${streak}/3</strong></span>
                <div class="flex items-center gap-1">
                  ${[0, 1, 2].map(i => `
                    <span class="w-4 h-1.5 rounded-full ${i < streakCapped ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-slate-700'}"></span>
                  `).join('')}
                </div>
              </div>

              <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px] pt-1 border-t border-slate-200/60 dark:border-slate-700 text-slate-600 dark:text-slate-400">
                <div>正解/誤答: <strong class="text-emerald-700">${w.correctCount || 0}</strong> / <strong class="text-rose-600">${w.wrongCount || 0}</strong></div>
                <div>追加日: <strong class="text-slate-800 dark:text-slate-200">${addedDateStr}</strong></div>
                <div>最終学習: <strong class="text-slate-800 dark:text-slate-200">${lastLearnedStr}</strong></div>
                <div>次回復習: <strong class="${w.isOverdue ? 'text-rose-600 font-black' : 'text-slate-800 dark:text-slate-200'}">${nextReviewStr}</strong></div>
              </div>
            </div>
          </div>

          <!-- アクションボタンエリア -->
          <div class="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-1.5">
            ${isLaterMode ? `
              <!-- ④ ひとつだけ選択してすぐ覚えるに追加 -->
              <button type="button" class="btn-add-one-urgent flex-1 py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black text-xs transition-all flex items-center justify-center gap-1.5 shadow-xs active:scale-98 cursor-pointer" data-id="${w.id}">
                <span>⚡</span>
                <span>＋ すぐ覚えるに追加</span>
              </button>
            ` : (isUrgentMode ? `
              <button type="button" class="btn-move-target flex-1 py-2 px-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 font-bold text-[11px] transition cursor-pointer" data-id="${w.id}" data-target="now">
                📚 「覚える」へ移動
              </button>
              <button type="button" class="btn-move-target py-2 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] transition cursor-pointer" data-id="${w.id}" data-target="later">
                ⏳ あとで
              </button>
            ` : `
              <button type="button" class="btn-move-target flex-1 py-2 px-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 font-bold text-[11px] transition cursor-pointer" data-id="${w.id}" data-target="urgent">
                ⚡ 「すぐ覚える」で特訓
              </button>
              <button type="button" class="btn-move-target py-2 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] transition cursor-pointer" data-id="${w.id}" data-target="later">
                ⏳ あとで覚える
              </button>
            `)}
          </div>

        </div>
      `;
    }).join('');

    // チェックボックス個別選択（③）
    listContainer.querySelectorAll('.chk-word-select').forEach(chk => {
      chk.addEventListener('change', (e) => {
        const id = chk.dataset.id;
        if (!id) return;
        if (chk.checked) {
          this.selectedWordIds.add(id);
        } else {
          this.selectedWordIds.delete(id);
        }
        this.updateSelectionUI(container);
        // 枠の色を即時更新
        const card = chk.closest('.rounded-2xl');
        if (card) {
          if (chk.checked) {
            card.classList.add('border-amber-500', 'bg-amber-50/40', 'shadow-md');
            card.classList.remove('border-slate-200');
          } else {
            card.classList.remove('border-amber-500', 'bg-amber-50/40', 'shadow-md');
            card.classList.add('border-slate-200');
          }
        }
      });
    });

    // 音声再生ボタン
    listContainer.querySelectorAll('.btn-play-audio').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const word = btn.dataset.word;
        if (word && typeof SpeechService !== 'undefined') {
          SpeechService.speak(word);
        }
      });
    });

    // ④ ひとつだけ追加ボタン（追加後も一覧画面に留まり続けて操作可能）
    listContainer.querySelectorAll('.btn-add-one-urgent').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const wordId = btn.dataset.id;
        const targetWord = visibleWords.find(w => w.id === wordId);
        const res = StorageService.addWordsToUrgent([wordId]);
        this.selectedWordIds.delete(wordId);
        if (typeof SoundEffects !== 'undefined' && SoundEffects.playSuccess) {
          try { SoundEffects.playSuccess(); } catch (_) {}
        }
        const msg = res.addedCount > 0
          ? `✅ 「${targetWord ? targetWord.mongolian : '単語'}」を「⚡ すぐ覚える」に追加しました（${res.addedCount}語 / 3回連続正解で覚えるへ移動）`
          : `ℹ️ すでに追加済みの単語です`;
        this.lastAddedNotice = msg;
        const box = container.querySelector('#bulk-add-feedback');
        const txt = container.querySelector('#bulk-add-feedback-text');
        if (box && txt) {
          txt.textContent = msg;
          box.classList.remove('hidden');
        }
        this.showToast(msg);
        this.updateSelectionUI(container);
        this.updateHeaderStats(container);
        this.renderList(container);
      });
    });

    // カテゴリー移動ボタン（履歴・addedAtを維持したまま移動）
    listContainer.querySelectorAll('.btn-move-target').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const wordId = btn.dataset.id;
        const newTarget = btn.dataset.target;
        const targetWord = visibleWords.find(w => w.id === wordId);

        StorageService.setWordLearningTarget(wordId, newTarget, { preserveHistory: true });
        if (typeof SoundEffects !== 'undefined' && SoundEffects.playClick) {
          try { SoundEffects.playClick(); } catch (_) {}
        }
        const label = newTarget === 'urgent' ? '⚡ すぐ覚える' : (newTarget === 'later' ? '⏳ あとで覚える' : '📚 覚える');
        this.showToast(`「${targetWord ? targetWord.mongolian : '単語'}」を「${label}」へ移動しました（学習履歴は維持）`);
        this.updateHeaderStats(container);
        this.renderList(container);
      });
    });
  }

  static updateHeaderStats(container) {
    const urgentWords = StorageService.getUrgentWords ? StorageService.getUrgentWords() : [];
    const nowWords = StorageService.getNowWords ? StorageService.getNowWords() : [];
    const laterWords = StorageService.getLaterWords ? StorageService.getLaterWords() : [];

    const uCnt = urgentWords.length;
    const nCnt = nowWords.length;
    const lCnt = laterWords.length;

    const elU = container.querySelector('#stat-urgent-count');
    if (elU) elU.innerHTML = `${uCnt}<span class="text-xs font-normal ml-0.5 text-white">語</span>`;

    const elN = container.querySelector('#stat-now-count');
    if (elN) elN.innerHTML = `${nCnt}<span class="text-xs font-normal ml-0.5 text-white">語</span>`;

    const elL = container.querySelector('#stat-later-count');
    if (elL) elL.innerHTML = `${lCnt}<span class="text-xs font-normal ml-0.5">語</span>`;

    const bU = container.querySelector('#badge-count-urgent');
    if (bU) bU.textContent = `${uCnt}語`;

    const bN = container.querySelector('#badge-count-now');
    if (bN) bN.textContent = `${nCnt}語`;

    const bL = container.querySelector('#badge-count-later');
    if (bL) bL.textContent = `${lCnt}語`;
  }

  static showToast(message) {
    let toast = document.getElementById('later-words-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'later-words-toast';
      document.body.appendChild(toast);
    }
    toast.className = 'fixed bottom-20 left-1/2 -translate-x-1/2 z-50 bg-slate-900/95 text-white px-4 py-2.5 rounded-2xl shadow-xl text-xs font-bold border border-slate-700 flex items-center gap-2 animate-fade-in max-w-[92vw]';
    toast.innerHTML = `<span>🎯</span><span>${message}</span>`;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      if (toast && toast.parentElement) {
        toast.style.transition = 'opacity 0.4s ease';
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 400);
      }
    }, 3000);
  }
}

if (typeof window !== 'undefined') {
  window.LaterWordsComponent = LaterWordsComponent;
}
