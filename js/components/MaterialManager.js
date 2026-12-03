// 教材管理・テキスト自動解析・CSV/JSONインポートエクスポートコンポーネント
import { StorageService } from '../services/storage.js';
import { TextParserService } from '../services/parser.js';
import { SrsService } from '../services/srs.js';
import { CyrillicKeyboard } from './CyrillicKeyboard.js';
import { SPECIAL_CYRILLIC_BAR } from '../utils/helpers.js';

// AI登録プロンプト用固定テンプレート
export const AI_WORD_IMPORT_PROMPT = `あなたはモンゴル語学習教材の単語データ作成アシスタントです。

私が送るモンゴル語の教材画像や文章を確認し、登場する単語や表現を抽出してください。

以下のルールを必ず守ってください。

あなたはモンゴル語教育の専門家であり、単語帳データの作成アシスタントです。

私が送るモンゴル語/日本語の単語、文章、教科書の写真、文法リストなどを分析し、学習アプリに登録できる形式に整理してください。

【出力ルール】

1. 必ず以下の形式で出力してください。

日本語: 食べる / モンゴル語: идэх / 語幹: ид

2. 動詞の場合
- 辞書形を記載する。
- 語幹を正確に抽出する。
- 不規則な活用や語幹変化があれば補足する。

3. 名詞の場合
- 日本語の意味とモンゴル語の辞書形を記載する。
- 必要に応じて複数の意味を区別する。

4. 形容詞・副詞の場合
- 基本形を記載する。
- 品詞に応じた正確な日本語訳をつける。

5. 文法表現・助詞・語尾の場合
- 単独の単語と混同しない。
- 文法的な意味と機能を日本語で記載する。
- 必要なら接続条件や例外も補足する。

6. 活用形しか提示されていない場合
- 元の辞書形を特定する。
- 元の語形と活用形を区別する。
- 確実に特定できない場合は推測で補わない。

7. 重複した単語は統合する。ただし、意味や品詞が異なる場合は別々に登録する。

8. 誤字やスペルミスを発見した場合は、正しい形に修正する。ただし、元の形も確認できるようにする。

【重要】
- 出力は必ず1単語につき1行。
- Excelにそのまま貼り付けられる形式にする。
- 説明文や見出しはデータ部分に混ぜない。
- 不明な情報を勝手に作らない。
- モンゴル語の綴り、語幹、意味を厳密に確認する。

【出力形式】
日本語: ○○ / モンゴル語: ○○ / 語幹: ○○

語幹が存在しない品詞は「語幹: なし」としてください。

最後に登録した単語数と、確認が必要な項目を別途報告してください。`;

export class MaterialManagerComponent {
  static state = {
    subTab: 'paste', // 'paste' | 'manual' | 'list' | 'backup'
    parsedPreviewItems: [],
    searchQuery: '',
    selectedCategory: 'all',
    selectedTargetFilter: 'all', // 'all' | 'urgent' | 'now' | 'later'
    defaultBatchTarget: 'urgent', // 新規追加は自動的に「すぐ覚える」へ登録
    selectedListIds: new Set(),
    listDisplayLimit: 80,
    listNotice: '',
    editingItem: null,
    aiPromptExpanded: true // AIプロンプトエリアの開閉状態
  };

  static render(container, onNavigate) {
    this.container = container;
    this.onNavigate = onNavigate;
    this.renderView();
  }

  static renderView() {
    this.container.innerHTML = `
      <div class="animate-fade-in max-w-4xl mx-auto px-3 sm:px-4 py-4 space-y-5">
        
        <!-- ヘッダー -->
        <div class="flex items-center justify-between border-b border-slate-200 pb-3">
          <div class="flex items-center gap-2">
            <span class="text-2xl">📚</span>
            <div>
              <h2 class="text-base sm:text-lg font-bold text-slate-800">教材の登録・管理</h2>
              <p class="text-xs text-slate-500">新規追加は自動で「⚡ すぐ覚える」へ登録（3回連続正解で「📚 覚える」へ自動習得）</p>
            </div>
          </div>
          <button type="button" id="btn-back-home" class="text-xs font-bold text-slate-500 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg transition active:scale-95 cursor-pointer">
            ✕ ホームへ戻る
          </button>
        </div>

        <!-- 🤖 AIで単語登録用データを作成（常時表示エリア） -->
        <div class="bg-gradient-to-r from-teal-50 via-emerald-50 to-cyan-50 border border-teal-200 rounded-2xl p-4 shadow-2xs space-y-3">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-teal-200/60 pb-2.5">
            <div class="flex items-center gap-2">
              <span class="text-xl">🤖</span>
              <div>
                <h3 class="text-xs sm:text-sm font-black text-teal-950 flex items-center gap-1.5">
                  AIで単語登録用データを作成
                  <span class="text-[10px] bg-teal-600 text-white font-bold px-1.5 py-0.5 rounded">ChatGPT / Claude対応</span>
                </h3>
                <p class="text-[11px] text-teal-800 mt-0.5">
                  教材の写真やテキストをAIに渡す際、以下の指示文をコピーして貼り付けると、アプリにそのまま貼り付けられる形式で単語を抽出してくれます。
                </p>
              </div>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <button type="button" id="btn-copy-ai-prompt" class="bg-teal-600 hover:bg-teal-700 active:scale-95 text-white font-black text-xs px-3.5 py-2 rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer">
                <span id="copy-ai-prompt-icon">📋</span>
                <span id="copy-ai-prompt-text">プロンプトをコピー</span>
              </button>
              <button type="button" id="btn-toggle-ai-prompt" class="text-xs font-bold text-teal-800 hover:text-teal-950 bg-white/80 border border-teal-300 px-2.5 py-2 rounded-xl transition cursor-pointer">
                ${this.state.aiPromptExpanded ? '▲ たたむ' : '▼ 表示する'}
              </button>
            </div>
          </div>

          <!-- アコーディオン本体 -->
          <div id="ai-prompt-content" class="${this.state.aiPromptExpanded ? 'block' : 'hidden'} space-y-2">
            <div class="relative">
              <textarea id="textarea-ai-prompt-readonly" readonly rows="8" class="w-full text-[11px] font-mono leading-relaxed bg-white/90 border border-teal-200 rounded-xl p-3 text-slate-800 focus:outline-hidden select-all resize-y shadow-inner">${AI_WORD_IMPORT_PROMPT}</textarea>
            </div>
            <div class="flex items-center justify-between text-[11px] text-teal-800 font-medium">
              <span>💡 出力された結果（日本語: ○○ / モンゴル語: ○○ / 語幹: ○○）を下記の「テキスト自動解析」に貼り付けてください。</span>
              <span class="text-teal-600 font-bold hidden sm:inline">クリックで全選択可能</span>
            </div>
          </div>
        </div>

        <!-- サブタブ -->
        <div class="flex border-b border-slate-200 text-xs font-bold gap-1 overflow-x-auto scrollbar-none">
          <button type="button" class="subtab-btn px-4 py-2 rounded-t-lg transition-all cursor-pointer whitespace-nowrap ${
            this.state.subTab === 'paste' ? 'bg-white text-emerald-800 border-t-2 border-emerald-600 shadow-2xs font-black' : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
          }" data-tab="paste">
            📋 テキスト自動解析・一括登録
          </button>

          <button type="button" class="subtab-btn px-4 py-2 rounded-t-lg transition-all cursor-pointer whitespace-nowrap ${
            this.state.subTab === 'manual' ? 'bg-white text-emerald-800 border-t-2 border-emerald-600 shadow-2xs font-black' : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
          }" data-tab="manual">
            ✍️ 単語を手動登録
          </button>

          <button type="button" class="subtab-btn px-4 py-2 rounded-t-lg transition-all cursor-pointer whitespace-nowrap ${
            this.state.subTab === 'list' ? 'bg-white text-emerald-800 border-t-2 border-emerald-600 shadow-2xs font-black' : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
          }" data-tab="list">
            📖 単語一覧・選択追加・管理
          </button>

          <button type="button" class="subtab-btn px-4 py-2 rounded-t-lg transition-all cursor-pointer whitespace-nowrap ${
            this.state.subTab === 'backup' ? 'bg-white text-emerald-800 border-t-2 border-emerald-600 shadow-2xs font-black' : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
          }" data-tab="backup">
            💾 CSV/JSON バックアップ
          </button>
        </div>

        <!-- タブコンテンツ -->
        <div id="tab-content-container">
          ${this.getTabContentHTML()}
        </div>

      </div>
    `;

    this.bindEvents();
  }

  static getTabContentHTML() {
    if (this.state.subTab === 'paste') return this.getPasteHTML();
    if (this.state.subTab === 'manual') return this.getManualHTML();
    if (this.state.subTab === 'list') return this.getListHTML();
    if (this.state.subTab === 'backup') return this.getBackupHTML();
    return '';
  }

  // ========================================================================
  // 1. テキスト自動解析タブ（新規登録は自動的に「すぐ覚える」へ）
  // ========================================================================
  static getPasteHTML() {
    const curTarget = this.state.defaultBatchTarget === 'later' ? 'later' : 'urgent';

    return `
      <div class="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-4">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 class="text-sm font-bold text-slate-800 mb-1">表形式やテキストを直接貼り付け</h3>
            <p class="text-xs text-slate-500 leading-relaxed">
              Excelからコピーした表（タブ区切り）、CSV、コロン形式（「日本語: 食べる / モンゴル語: идэх / 語幹: ид」）などを自動判別します。
            </p>
          </div>
          <span class="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-black">
            ⚡ 新規登録 → 自動「すぐ覚える」
          </span>
        </div>

        <div>
          <textarea id="textarea-paste-input" rows="6" 
            class="w-full text-xs font-mono p-3 rounded-xl border border-slate-300 focus:border-emerald-500 focus:outline-hidden text-slate-800" 
            placeholder="例1:&#10;日本語: 食べる / モンゴル語: идэх / 語幹: ид&#10;&#10;例2（タブやハイフン区切り）:&#10;学校	сургууль&#10;本	ном"></textarea>
        </div>

        <div class="flex flex-wrap gap-2 items-center">
          <button type="button" id="btn-parse-text" class="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-xs transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer">
            <span>⚡</span> 自動解析を実行
          </button>
          <button type="button" id="btn-load-sample-text" class="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-all cursor-pointer">
            サンプル貼り付け
          </button>
        </div>

        <!-- プレビューと修正テーブル -->
        ${this.state.parsedPreviewItems.length > 0 ? `
          <div class="space-y-4 pt-3 border-t border-slate-200 animate-fade-in">
            
            <!-- 登録先確認バー（新規単語は自動的に「すぐ覚える」へ登録） -->
            <div class="bg-amber-50/70 p-3.5 rounded-xl border border-amber-200 space-y-2">
              <div class="flex items-center justify-between">
                <span class="text-xs font-black text-amber-950 flex items-center gap-1.5">
                  <span>⚡</span> 登録先（新規追加は自動的に「すぐ覚える」へ登録・3回連続正解で「覚える」へ移動）
                </span>
                <span class="text-xs font-bold text-emerald-700">解析成功: ${this.state.parsedPreviewItems.length} 件</span>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <label class="flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition ${curTarget === 'urgent' ? 'bg-amber-100/80 border-amber-500 text-amber-950 font-bold shadow-2xs' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'}">
                  <input type="radio" name="batch-target-choice" value="urgent" class="accent-amber-600" ${curTarget === 'urgent' ? 'checked' : ''}>
                  <div>
                    <div class="font-bold flex items-center gap-1"><span>⚡</span> すぐ覚える（自動・推奨）</div>
                    <div class="text-[10px] text-slate-600">新規学習・忘却曲線スタート・3連続正解で「覚える」へ</div>
                  </div>
                </label>

                <label class="flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition ${curTarget === 'later' ? 'bg-slate-200 border-slate-400 text-slate-900 font-bold shadow-2xs' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'}">
                  <input type="radio" name="batch-target-choice" value="later" class="accent-slate-600" ${curTarget === 'later' ? 'checked' : ''}>
                  <div>
                    <div class="font-bold flex items-center gap-1"><span>⏳</span> あとで覚える（一時保管）</div>
                    <div class="text-[10px] text-slate-600">今は出題せず保管庫へ保存</div>
                  </div>
                </label>
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-xs text-slate-500">重複した既存単語は自動で保護・スキップされます</span>
              <button type="button" id="btn-commit-batch" class="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-black rounded-xl text-xs shadow-md transition-all active:scale-95 cursor-pointer flex items-center gap-1.5">
                <span>✓</span> この内容で一括登録する
              </button>
            </div>

            <div class="overflow-x-auto max-h-72 border border-slate-200 rounded-xl">
              <table class="w-full text-xs text-left">
                <thead class="bg-slate-50 text-slate-600 uppercase border-b border-slate-200 sticky top-0">
                  <tr>
                    <th class="p-2">日本語</th>
                    <th class="p-2">モンゴル語</th>
                    <th class="p-2">語幹</th>
                    <th class="p-2">品詞</th>
                    <th class="p-2 w-28">登録先</th>
                    <th class="p-2 w-10">操作</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  ${this.state.parsedPreviewItems.map((item, idx) => {
                    const rowTarget = item.learningTarget === 'later' ? 'later' : 'urgent';
                    return `
                      <tr class="hover:bg-slate-50">
                        <td class="p-1.5"><input type="text" class="preview-edit-field w-full p-1 border rounded text-xs" data-idx="${idx}" data-field="japanese" value="${item.japanese}"></td>
                        <td class="p-1.5"><input type="text" class="preview-edit-field w-full p-1 border rounded text-xs font-mono" data-idx="${idx}" data-field="mongolian" value="${item.mongolian}"></td>
                        <td class="p-1.5"><input type="text" class="preview-edit-field w-full p-1 border rounded text-xs font-mono" data-idx="${idx}" data-field="root" value="${item.root || ''}"></td>
                        <td class="p-1.5"><input type="text" class="preview-edit-field w-full p-1 border rounded text-xs" data-idx="${idx}" data-field="pos" value="${item.pos || ''}"></td>
                        <td class="p-1.5">
                          <select class="preview-target-select w-full p-1 border rounded text-[11px] font-bold ${rowTarget === 'urgent' ? 'bg-amber-50 text-amber-900 border-amber-300' : 'bg-slate-100 text-slate-700'}" data-idx="${idx}">
                            <option value="urgent" ${rowTarget === 'urgent' ? 'selected' : ''}>⚡すぐ覚える</option>
                            <option value="later" ${rowTarget === 'later' ? 'selected' : ''}>⏳あとで</option>
                          </select>
                        </td>
                        <td class="p-1.5 text-center">
                          <button type="button" class="btn-remove-preview-row text-rose-500 hover:text-rose-700 font-bold text-xs cursor-pointer" data-idx="${idx}">✕</button>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>

          </div>
        ` : ''}

      </div>
    `;
  }

  // ========================================================================
  // 2. 単語手動登録タブ（新規登録は自動的に「すぐ覚える」へ）
  // ========================================================================
  static getManualHTML() {
    return `
      <div class="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-sm font-bold text-slate-800">単語・表現の手動登録</h3>
          <span class="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-black">
            ⚡ 新規追加は自動で「すぐ覚える」へ登録
          </span>
        </div>

        <form id="form-manual-add" class="space-y-4">
          
          <!-- 登録先の選択（初期値・標準：すぐ覚える） -->
          <div class="bg-amber-50/60 p-3 rounded-xl border border-amber-200 space-y-1.5">
            <label class="block text-xs font-black text-amber-950 flex items-center gap-1.5">
              <span>⚡</span> 登録先（新規追加は自動的に「すぐ覚える」へ登録されます）
            </label>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <label class="flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer bg-white border-amber-400">
                <input type="radio" name="manual-target" value="urgent" checked class="accent-amber-600">
                <div>
                  <div class="font-bold flex items-center gap-1 text-slate-900"><span>⚡</span> すぐ覚える（標準・推奨）</div>
                  <div class="text-[10px] text-slate-500">追加日時を記録し、3回連続正解で「覚える」へ自動移動</div>
                </div>
              </label>

              <label class="flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer bg-white border-slate-200 hover:border-slate-400">
                <input type="radio" name="manual-target" value="later" class="accent-slate-600">
                <div>
                  <div class="font-bold flex items-center gap-1 text-slate-900"><span>⏳</span> あとで覚える（保留）</div>
                  <div class="text-[10px] text-slate-500">今はテストに出題せず保管庫に保存</div>
                </div>
              </label>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">日本語 <span class="text-rose-500">*</span></label>
              <input type="text" id="manual-ja" required placeholder="例: 食べる" class="w-full text-xs p-2.5 border border-slate-300 rounded-lg focus:border-emerald-500 focus:outline-hidden">
            </div>

            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">モンゴル語（キリル文字） <span class="text-rose-500">*</span></label>
              <input type="text" id="manual-mn" required placeholder="例: идэх" class="w-full text-xs p-2.5 border border-slate-300 rounded-lg focus:border-emerald-500 focus:outline-hidden cyrillic-text cyrillic-input" data-cyrillic="true">
              <div class="flex items-center gap-1 overflow-x-auto py-1 scrollbar-none mt-1">
                ${SPECIAL_CYRILLIC_BAR.slice(0, 8).map(c => `
                  <button type="button" class="btn-quick-char-manual px-1.5 py-0.5 text-[10px] font-bold bg-slate-100 text-slate-700 rounded border border-slate-200 cursor-pointer" data-char="${c}">${c}</button>
                `).join('')}
              </div>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">語幹（動詞の場合）</label>
              <input type="text" id="manual-root" placeholder="例: ид" class="w-full text-xs p-2.5 border border-slate-300 rounded-lg focus:border-emerald-500 focus:outline-hidden">
            </div>

            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">品詞</label>
              <select id="manual-pos" class="w-full text-xs p-2.5 border border-slate-300 rounded-lg focus:border-emerald-500 focus:outline-hidden bg-white">
                <option value="動詞">動詞</option>
                <option value="名詞" selected>名詞</option>
                <option value="形容詞">形容詞</option>
                <option value="副詞">副詞</option>
                <option value="数詞">数詞</option>
                <option value="代名詞">代名詞</option>
                <option value="後置詞">後置詞</option>
                <option value="接続詞">接続詞</option>
                <option value="感動詞">感動詞</option>
                <option value="その他">その他</option>
              </select>
            </div>

            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">カテゴリー / ジャンル</label>
              <input type="text" id="manual-cat" placeholder="例: 食べ物" class="w-full text-xs p-2.5 border border-slate-300 rounded-lg focus:border-emerald-500 focus:outline-hidden">
            </div>
          </div>

          <div>
            <label class="block text-xs font-bold text-slate-700 mb-1">解説・文法メモ・例文</label>
            <input type="text" id="manual-note" placeholder="例: 不規則動詞、女性母音" class="w-full text-xs p-2.5 border border-slate-300 rounded-lg focus:border-emerald-500 focus:outline-hidden">
          </div>

          <button type="submit" class="w-full py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-black rounded-xl text-xs shadow-xs transition-all active:scale-98 cursor-pointer">
            「⚡ すぐ覚える」へ登録する
          </button>
        </form>
      </div>
    `;
  }

  static getFilteredListItems() {
    const vocabList = StorageService.getAllVocabulary();
    let displayList = vocabList;

    if (this.state.searchQuery) {
      const q = this.state.searchQuery.toLowerCase();
      displayList = displayList.filter(v => 
        (v.mongolian && v.mongolian.toLowerCase().includes(q)) || 
        (v.japanese && v.japanese.toLowerCase().includes(q)) ||
        (v.root && v.root.toLowerCase().includes(q))
      );
    }

    if (this.state.selectedCategory !== 'all') {
      displayList = displayList.filter(v => v.category === this.state.selectedCategory);
    }

    if (this.state.selectedTargetFilter !== 'all') {
      displayList = displayList.filter(v => v.learningTarget === this.state.selectedTargetFilter);
    }

    return displayList;
  }

  // ========================================================================
  // 3. 登録済み単語一覧タブ（4つの一括追加方法・進捗/忘却曲線表示・カテゴリー変更）
  // ========================================================================
  static getListHTML() {
    const vocabList = StorageService.getAllVocabulary();
    const categories = Array.from(new Set(vocabList.map(v => v.category || 'その他'))).filter(Boolean);
    const displayList = this.getFilteredListItems();
    const visibleList = displayList.slice(0, this.state.listDisplayLimit);

    const countUrgent = vocabList.filter(v => v.learningTarget === 'urgent').length;
    const countNow = vocabList.filter(v => v.learningTarget === 'now').length;
    const countLater = vocabList.filter(v => v.learningTarget === 'later').length;
    const todayStr = SrsService.getTodayString();

    return `
      <div class="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-xs space-y-4">
        
        <!-- 3カテゴリー概要バッジ -->
        <div class="grid grid-cols-3 gap-2 text-xs">
          <div class="p-2.5 rounded-xl border bg-amber-50/70 border-amber-300 flex items-center justify-between cursor-pointer hover:bg-amber-100/60" id="btn-quick-filter-urgent">
            <span class="font-black text-amber-950 flex items-center gap-1"><span>⚡</span> すぐ覚える</span>
            <span class="font-black text-amber-800 font-mono text-sm">${countUrgent}</span>
          </div>
          <div class="p-2.5 rounded-xl border bg-emerald-50/70 border-emerald-200 flex items-center justify-between cursor-pointer hover:bg-emerald-100/60" id="btn-quick-filter-now">
            <span class="font-black text-emerald-950 flex items-center gap-1"><span>📚</span> 覚える</span>
            <span class="font-black text-emerald-800 font-mono text-sm">${countNow}</span>
          </div>
          <div class="p-2.5 rounded-xl border bg-slate-50 border-slate-200 flex items-center justify-between cursor-pointer hover:bg-slate-100" id="btn-quick-filter-later">
            <span class="font-black text-slate-800 flex items-center gap-1"><span>⏳</span> あとで覚える</span>
            <span class="font-black text-slate-700 font-mono text-sm">${countLater}</span>
          </div>
        </div>

        <!-- 4つの一括選択・追加アクションバー -->
        <div class="bg-amber-50/60 border border-amber-200 rounded-xl p-3 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span class="font-black text-amber-950">🚀 一覧から「⚡ すぐ覚える」へ一括・選択追加</span>
            <span class="font-bold text-slate-700">選択中: <strong id="mm-selected-count" class="text-orange-600">${this.state.selectedListIds.size}</strong> 語</span>
          </div>
          <div class="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
            <button type="button" id="btn-mm-add-all" class="py-2 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-[11px] cursor-pointer">
              ① すべての単語を追加
            </button>
            <button type="button" id="btn-mm-add-random-30" class="py-2 px-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-[11px] cursor-pointer">
              ② 🎲 30個ランダムに追加
            </button>
            <button type="button" id="btn-mm-add-selected" class="py-2 px-2.5 ${this.state.selectedListIds.size > 0 ? 'bg-amber-600 hover:bg-amber-700 text-white' : 'bg-slate-200 text-slate-500 cursor-not-allowed'} font-bold rounded-lg text-[11px] cursor-pointer" ${this.state.selectedListIds.size === 0 ? 'disabled' : ''}>
              ③ 選択を追加 (${this.state.selectedListIds.size})
            </button>
            <div class="flex gap-1">
              <button type="button" id="btn-mm-select-all" class="flex-1 py-2 px-1.5 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold rounded-lg text-[10px] cursor-pointer">
                すべて選択
              </button>
              <button type="button" id="btn-mm-deselect-all" class="flex-1 py-2 px-1.5 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold rounded-lg text-[10px] cursor-pointer">
                選択解除
              </button>
            </div>
          </div>
          ${this.state.listNotice ? `
            <div class="p-2 rounded-lg bg-emerald-100 border border-emerald-300 text-emerald-950 text-[11px] font-bold">
              ${this.state.listNotice}
            </div>
          ` : ''}
        </div>

        <!-- 検索と絞り込み -->
        <div class="flex flex-col sm:flex-row gap-2">
          <input type="text" id="input-vocab-search" value="${this.state.searchQuery}" placeholder="単語を検索（日本語・キリル文字・語幹）..." class="flex-1 text-xs p-2.5 border border-slate-300 rounded-lg">
          
          <select id="select-vocab-filter-target" class="text-xs p-2.5 border border-slate-300 rounded-lg bg-white font-bold text-slate-800">
            <option value="all" ${this.state.selectedTargetFilter === 'all' ? 'selected' : ''}>すべてのカテゴリー (${vocabList.length})</option>
            <option value="urgent" ${this.state.selectedTargetFilter === 'urgent' ? 'selected' : ''}>⚡ すぐ覚える (${countUrgent})</option>
            <option value="now" ${this.state.selectedTargetFilter === 'now' ? 'selected' : ''}>📚 覚える (${countNow})</option>
            <option value="later" ${this.state.selectedTargetFilter === 'later' ? 'selected' : ''}>⏳ あとで覚える (${countLater})</option>
          </select>

          <select id="select-vocab-filter-cat" class="text-xs p-2.5 border border-slate-300 rounded-lg bg-white text-slate-700">
            <option value="all">すべてのジャンル</option>
            ${categories.map(c => `
              <option value="${c}" ${this.state.selectedCategory === c ? 'selected' : ''}>${c}</option>
            `).join('')}
          </select>
        </div>

        <!-- 一覧テーブル -->
        <div class="overflow-x-auto max-h-[480px] border border-slate-200 rounded-xl">
          <table class="w-full text-xs text-left">
            <thead class="bg-slate-50 text-slate-600 uppercase border-b border-slate-200 sticky top-0 z-10 text-[11px]">
              <tr>
                <th class="p-2 w-8 text-center">選択</th>
                <th class="p-2">モンゴル語 / 日本語</th>
                <th class="p-2">連続正解 / 状態</th>
                <th class="p-2">正誤 / 追加・学習・次回日</th>
                <th class="p-2">カテゴリー変更</th>
                <th class="p-2 text-center">操作</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${visibleList.length === 0 ? `
                <tr>
                  <td colspan="6" class="p-4 text-center text-slate-400">該当する単語はありません</td>
                </tr>
              ` : visibleList.map(item => {
                const target = item.learningTarget || 'now';
                const streak = item.consecutiveCorrect || 0;
                const isSel = this.state.selectedListIds.has(item.id);
                const addedD = item.addedAt ? SrsService.formatShortDate(item.addedAt) : '—';
                const lastD = item.lastLearnedAt ? SrsService.formatShortDate(item.lastLearnedAt) : '未学習';
                const nextD = item.nextReviewDate ? SrsService.formatShortDate(item.nextReviewDate) : '—';
                const dueTag = (target !== 'later' && item.isOverdue)
                  ? '<span class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[9px] font-black">期限超過</span>'
                  : ((target !== 'later' && item.nextReviewDate === todayStr)
                      ? '<span class="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[9px] font-black">今日復習</span>'
                      : '');

                return `
                  <tr class="hover:bg-slate-50 ${isSel ? 'bg-amber-50/50' : ''}">
                    <td class="p-2 text-center">
                      <input type="checkbox" class="chk-mm-row w-4 h-4 accent-amber-600 rounded cursor-pointer" data-id="${item.id}" ${isSel ? 'checked' : ''}>
                    </td>
                    <td class="p-2">
                      <div class="font-mono font-bold text-slate-900 flex items-center gap-1">
                        <span>${item.mongolian || ''}</span>
                        ${item.isNewlyAdded ? '<span class="px-1 rounded bg-pink-100 text-pink-800 text-[9px] font-black">NEW</span>' : ''}
                      </div>
                      <div class="text-slate-600 text-[11px]">${item.japanese || ''}</div>
                    </td>
                    <td class="p-2">
                      <div class="font-bold text-[11px] ${streak >= 3 || item.isMastered ? 'text-emerald-700' : 'text-amber-700'}">
                        ${streak}/3 ${item.isMastered ? '✅習得済' : (target === 'urgent' ? '🔥習得中' : '📚復習中')}
                      </div>
                      <div class="w-16 bg-slate-200 h-1.5 rounded-full overflow-hidden mt-1">
                        <div class="bg-emerald-500 h-full" style="width: ${Math.min(100, Math.round((streak / 3) * 100))}%"></div>
                      </div>
                    </td>
                    <td class="p-2 text-[10px] text-slate-600 space-y-0.5">
                      <div>正: <strong class="text-emerald-700">${item.correctCount || 0}</strong> / 誤: <strong class="text-rose-600">${item.wrongCount || 0}</strong> ${dueTag}</div>
                      <div>追: ${addedD} / 学: ${lastD} / 次: <strong class="${item.isOverdue ? 'text-rose-600' : ''}">${nextD}</strong></div>
                    </td>
                    <td class="p-2">
                      <select class="select-change-target text-[11px] font-bold p-1 rounded border cursor-pointer ${
                        target === 'urgent' ? 'bg-amber-100 text-amber-900 border-amber-300' :
                        target === 'later' ? 'bg-slate-100 text-slate-700 border-slate-300' :
                        'bg-emerald-100 text-emerald-900 border-emerald-300'
                      }" data-wordid="${item.id}">
                        <option value="urgent" ${target === 'urgent' ? 'selected' : ''}>⚡ すぐ覚える</option>
                        <option value="now" ${target === 'now' ? 'selected' : ''}>📚 覚える</option>
                        <option value="later" ${target === 'later' ? 'selected' : ''}>⏳ あとで覚える</option>
                      </select>
                    </td>
                    <td class="p-2 text-center space-x-1 whitespace-nowrap">
                      ${target === 'later' ? `
                        <button type="button" class="btn-mm-add-one px-2 py-1 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded text-[10px] cursor-pointer" data-id="${item.id}" title="すぐ覚えるに追加">
                          ＋追加
                        </button>
                      ` : ''}
                      <button type="button" class="btn-delete-item text-rose-500 hover:text-rose-700 font-bold cursor-pointer" data-id="${item.id}" title="削除">
                        🗑️
                      </button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>

        <div class="text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>表示中: ${visibleList.length} 件 / 一致: ${displayList.length} 件 / 全 ${vocabList.length} 語</span>
          ${displayList.length > this.state.listDisplayLimit ? `
            <button type="button" id="btn-mm-load-more" class="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg text-xs cursor-pointer">
              さらに表示 (+100件) ↓
            </button>
          ` : ''}
        </div>

      </div>
    `;
  }

  // ========================================================================
  // 4. バックアップタブ
  // ========================================================================
  static getBackupHTML() {
    return `
      <div class="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-4">
        <div>
          <h3 class="text-sm font-bold text-slate-800 mb-1">データのバックアップ・復元</h3>
          <p class="text-xs text-slate-500">登録した単語データ・追加日時・忘却曲線スケジュールをCSVやJSONでエクスポートできます。</p>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          <div class="p-4 border border-slate-200 rounded-xl space-y-2">
            <h4 class="text-xs font-bold text-slate-700">CSV形式でエクスポート</h4>
            <p class="text-[11px] text-slate-500">Excelやスプレッドシートで開いて編集できる形式です。</p>
            <button type="button" id="btn-export-csv" class="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-lg text-xs transition cursor-pointer">
              📄 CSVをダウンロード
            </button>
          </div>

          <div class="p-4 border border-slate-200 rounded-xl space-y-2">
            <h4 class="text-xs font-bold text-slate-700">JSON形式でエクスポート</h4>
            <p class="text-[11px] text-slate-500">学習進捗・3カテゴリーを含めた完全バックアップファイルです。</p>
            <button type="button" id="btn-export-json" class="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-lg text-xs transition cursor-pointer">
              📦 JSONをダウンロード
            </button>
          </div>
        </div>
      </div>
    `;
  }

  // ========================================================================
  // 5. イベントバインド
  // ========================================================================
  static bindEvents() {
    const homeBtn = this.container.querySelector('#btn-back-home');
    if (homeBtn) {
      homeBtn.addEventListener('click', () => {
        if (this.onNavigate) this.onNavigate('home');
      });
    }

    // AIプロンプトのコピー機能
    const copyPromptBtn = this.container.querySelector('#btn-copy-ai-prompt');
    if (copyPromptBtn) {
      copyPromptBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(AI_WORD_IMPORT_PROMPT);
          const iconSpan = this.container.querySelector('#copy-ai-prompt-icon');
          const textSpan = this.container.querySelector('#copy-ai-prompt-text');
          if (iconSpan) iconSpan.textContent = '✓';
          if (textSpan) textSpan.textContent = 'コピーしました！';
          copyPromptBtn.classList.remove('bg-teal-600', 'hover:bg-teal-700');
          copyPromptBtn.classList.add('bg-emerald-700');

          setTimeout(() => {
            if (iconSpan) iconSpan.textContent = '📋';
            if (textSpan) textSpan.textContent = 'プロンプトをコピー';
            copyPromptBtn.classList.remove('bg-emerald-700');
            copyPromptBtn.classList.add('bg-teal-600', 'hover:bg-teal-700');
          }, 2000);
        } catch (err) {
          const ta = this.container.querySelector('#textarea-ai-prompt-readonly');
          if (ta) {
            ta.select();
            document.execCommand('copy');
            alert('プロンプトをクリップボードにコピーしました！');
          }
        }
      });
    }

    // AIプロンプトの開閉トグル
    const togglePromptBtn = this.container.querySelector('#btn-toggle-ai-prompt');
    if (togglePromptBtn) {
      togglePromptBtn.addEventListener('click', () => {
        this.state.aiPromptExpanded = !this.state.aiPromptExpanded;
        const content = this.container.querySelector('#ai-prompt-content');
        if (content) {
          if (this.state.aiPromptExpanded) {
            content.classList.remove('hidden');
            togglePromptBtn.textContent = '▲ たたむ';
          } else {
            content.classList.add('hidden');
            togglePromptBtn.textContent = '▼ 表示する';
          }
        }
      });
    }

    // サブタブ切り替え
    this.container.querySelectorAll('.subtab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.state.subTab = btn.getAttribute('data-tab');
        this.renderView();
      });
    });

    // --- 自動解析タブの処理 ---
    if (this.state.subTab === 'paste') {
      const parseBtn = this.container.querySelector('#btn-parse-text');
      const sampleBtn = this.container.querySelector('#btn-load-sample-text');
      const textarea = this.container.querySelector('#textarea-paste-input');
      const commitBtn = this.container.querySelector('#btn-commit-batch');

      if (sampleBtn && textarea) {
        sampleBtn.addEventListener('click', () => {
          textarea.value = `日本語: 食べる / モンゴル語: идэх / 語幹: ид\n日本語: 行く / モンゴル語: явах / 語幹: яв\n日本語: 学校 / モンゴル語: сургууль / 語幹: なし\n日本語: 本 / モンゴル語: ном / 語幹: なし`;
        });
      }

      if (parseBtn && textarea) {
        parseBtn.addEventListener('click', () => {
          const raw = textarea.value;
          const parsed = TextParserService.parseRawText(raw);
          if (parsed.length === 0) {
            alert('有効な単語データを抽出できませんでした。テキストの形式をご確認ください。');
            return;
          }
          // 新規追加は自動的に「すぐ覚える」に設定
          this.state.parsedPreviewItems = parsed.map(item => ({
            ...item,
            learningTarget: this.state.defaultBatchTarget === 'later' ? 'later' : 'urgent'
          }));
          this.renderView();
        });
      }

      this.container.querySelectorAll('input[name="batch-target-choice"]').forEach(radio => {
        radio.addEventListener('change', (e) => {
          this.state.defaultBatchTarget = e.target.value;
          this.state.parsedPreviewItems.forEach(item => {
            item.learningTarget = e.target.value;
          });
          this.renderView();
        });
      });

      this.container.querySelectorAll('.preview-target-select').forEach(sel => {
        sel.addEventListener('change', () => {
          const idx = parseInt(sel.getAttribute('data-idx'), 10);
          if (this.state.parsedPreviewItems[idx]) {
            this.state.parsedPreviewItems[idx].learningTarget = sel.value;
          }
        });
      });

      this.container.querySelectorAll('.btn-remove-preview-row').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = parseInt(btn.getAttribute('data-idx'), 10);
          this.state.parsedPreviewItems.splice(idx, 1);
          this.renderView();
        });
      });

      this.container.querySelectorAll('.preview-edit-field').forEach(input => {
        input.addEventListener('input', (e) => {
          const idx = parseInt(input.getAttribute('data-idx'), 10);
          const field = input.getAttribute('data-field');
          if (this.state.parsedPreviewItems[idx]) {
            this.state.parsedPreviewItems[idx][field] = e.target.value;
          }
        });
      });

      if (commitBtn) {
        commitBtn.addEventListener('click', () => {
          if (this.state.parsedPreviewItems.length === 0) return;
          const target = this.state.defaultBatchTarget === 'later' ? 'later' : 'urgent';
          const count = StorageService.addVocabularyBatch(this.state.parsedPreviewItems, target);
          this.state.listNotice = `✅ ${count} 件の単語を「${target === 'later' ? '⏳ あとで覚える' : '⚡ すぐ覚える'}」に登録しました！`;
          alert(`${count} 件の単語データを登録しました！（新規登録は「すぐ覚える」に追加され、追加日時と忘却曲線が設定されました）`);
          this.state.parsedPreviewItems = [];
          this.state.subTab = 'list';
          this.state.selectedTargetFilter = target;
          this.renderView();
        });
      }
    }

    // --- 手動登録タブの処理 ---
    if (this.state.subTab === 'manual') {
      const manualForm = this.container.querySelector('#form-manual-add');
      if (manualForm) {
        this.container.querySelectorAll('.btn-quick-char-manual').forEach(btn => {
          btn.addEventListener('click', () => {
            const char = btn.getAttribute('data-char');
            const input = this.container.querySelector('#manual-mn');
            if (input) {
              input.value += char;
              input.focus();
            }
          });
        });

        manualForm.addEventListener('submit', (e) => {
          e.preventDefault();
          const ja = this.container.querySelector('#manual-ja').value.trim();
          const mn = this.container.querySelector('#manual-mn').value.trim();
          const root = this.container.querySelector('#manual-root').value.trim();
          const pos = this.container.querySelector('#manual-pos').value;
          const cat = this.container.querySelector('#manual-cat').value.trim();
          const note = this.container.querySelector('#manual-note').value.trim();

          const targetRadio = this.container.querySelector('input[name="manual-target"]:checked');
          const target = (targetRadio && targetRadio.value === 'later') ? 'later' : 'urgent';

          if (!ja || !mn) {
            alert('日本語とモンゴル語は必須です。');
            return;
          }

          const newItem = {
            japanese: ja,
            mongolian: mn,
            root: root || (pos === '動詞' ? mn.replace(/х$/, '') : ''),
            pos: pos,
            category: cat || '教材登録',
            notes: note,
            explanation: note,
            learningTarget: target
          };

          const result = StorageService.addVocabularyItem(newItem, target);
          if (result && result._skippedDuplicate) {
            alert(`「${mn}（${ja}）」はすでに学習リストに登録されているため重複登録しませんでした。`);
          } else {
            alert(`「${mn}（${ja}）」を「${target === 'later' ? '⏳ あとで覚える' : '⚡ すぐ覚える'}」に登録しました！`);
            this.state.listNotice = `✅ 「${mn}」を登録しました！`;
          }
          manualForm.reset();
          this.state.subTab = 'list';
          this.state.selectedTargetFilter = target;
          this.renderView();
        });
      }
    }

    // --- 一覧タブの処理 ---
    if (this.state.subTab === 'list') {
      const searchInput = this.container.querySelector('#input-vocab-search');
      if (searchInput) {
        searchInput.addEventListener('input', (e) => {
          this.state.searchQuery = e.target.value;
          this.state.listDisplayLimit = 80;
          this.renderView();
        });
      }

      this.container.querySelector('#btn-quick-filter-urgent')?.addEventListener('click', () => {
        this.state.selectedTargetFilter = 'urgent';
        this.state.listDisplayLimit = 80;
        this.renderView();
      });
      this.container.querySelector('#btn-quick-filter-now')?.addEventListener('click', () => {
        this.state.selectedTargetFilter = 'now';
        this.state.listDisplayLimit = 80;
        this.renderView();
      });
      this.container.querySelector('#btn-quick-filter-later')?.addEventListener('click', () => {
        this.state.selectedTargetFilter = 'later';
        this.state.listDisplayLimit = 80;
        this.renderView();
      });

      const targetFilterSelect = this.container.querySelector('#select-vocab-filter-target');
      if (targetFilterSelect) {
        targetFilterSelect.addEventListener('change', (e) => {
          this.state.selectedTargetFilter = e.target.value;
          this.state.listDisplayLimit = 80;
          this.renderView();
        });
      }

      const catSelect = this.container.querySelector('#select-vocab-filter-cat');
      if (catSelect) {
        catSelect.addEventListener('change', (e) => {
          this.state.selectedCategory = e.target.value;
          this.state.listDisplayLimit = 80;
          this.renderView();
        });
      }

      // 4つの一括追加アクション
      this.container.querySelector('#btn-mm-select-all')?.addEventListener('click', () => {
        const filtered = this.getFilteredListItems();
        filtered.forEach(w => this.state.selectedListIds.add(w.id));
        this.renderView();
      });

      this.container.querySelector('#btn-mm-deselect-all')?.addEventListener('click', () => {
        this.state.selectedListIds.clear();
        this.renderView();
      });

      this.container.querySelector('#btn-mm-add-selected')?.addEventListener('click', () => {
        const ids = Array.from(this.state.selectedListIds);
        if (ids.length === 0) return;
        const res = StorageService.addWordsToUrgent(ids);
        this.state.selectedListIds.clear();
        this.state.listNotice = `✅ ${res.addedCount}語を「⚡ すぐ覚える」に追加しました！（重複スキップ: ${res.skippedCount}語）`;
        this.renderView();
      });

      this.container.querySelector('#btn-mm-add-random-30')?.addEventListener('click', () => {
        const candidates = this.getFilteredListItems().filter(w => w.learningTarget === 'later');
        const pool = candidates.length > 0 ? [...candidates] : this.getFilteredListItems().filter(w => w.learningTarget !== 'urgent' && w.learningTarget !== 'now');
        if (pool.length === 0) {
          this.state.listNotice = 'ℹ️ 追加可能な未登録単語がありません。';
          this.renderView();
          return;
        }
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        const picked = pool.slice(0, Math.min(30, pool.length));
        const res = StorageService.addWordsToUrgent(picked.map(w => w.id));
        this.state.listNotice = `✅ ランダムに ${res.addedCount}語を「⚡ すぐ覚える」に追加しました！`;
        this.renderView();
      });

      this.container.querySelector('#btn-mm-add-all')?.addEventListener('click', () => {
        const unadded = this.getFilteredListItems().filter(w => w.learningTarget === 'later');
        if (unadded.length === 0) {
          this.state.listNotice = 'ℹ️ 追加可能な単語がありません（すでに追加済みです）。';
          this.renderView();
          return;
        }
        if (unadded.length > 50 && !confirm(`対象 ${unadded.length}語 をすべて「⚡ すぐ覚える」に追加しますか？`)) {
          return;
        }
        const res = StorageService.addWordsToUrgent(unadded.map(w => w.id));
        this.state.listNotice = `✅ ${res.addedCount}語をすべて「⚡ すぐ覚える」に追加しました！`;
        this.renderView();
      });

      this.container.querySelectorAll('.chk-mm-row').forEach(chk => {
        chk.addEventListener('change', () => {
          const id = chk.dataset.id;
          if (!id) return;
          if (chk.checked) this.state.selectedListIds.add(id);
          else this.state.selectedListIds.delete(id);
          const cntEl = this.container.querySelector('#mm-selected-count');
          if (cntEl) cntEl.textContent = String(this.state.selectedListIds.size);
          const addBtn = this.container.querySelector('#btn-mm-add-selected');
          if (addBtn) {
            addBtn.textContent = `③ 選択を追加 (${this.state.selectedListIds.size})`;
            addBtn.disabled = this.state.selectedListIds.size === 0;
            addBtn.className = this.state.selectedListIds.size > 0
              ? 'py-2 px-2.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-[11px] cursor-pointer'
              : 'py-2 px-2.5 bg-slate-200 text-slate-500 cursor-not-allowed font-bold rounded-lg text-[11px]';
          }
        });
      });

      this.container.querySelectorAll('.btn-mm-add-one').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.id;
          const res = StorageService.addWordsToUrgent([id]);
          this.state.selectedListIds.delete(id);
          this.state.listNotice = `✅ ${res.addedCount}語を「⚡ すぐ覚える」に追加しました！`;
          this.renderView();
        });
      });

      this.container.querySelector('#btn-mm-load-more')?.addEventListener('click', () => {
        this.state.listDisplayLimit += 100;
        this.renderView();
      });

      // 単語ごとの登録先変更（学習履歴・addedAtを維持）
      this.container.querySelectorAll('.select-change-target').forEach(sel => {
        sel.addEventListener('change', () => {
          const wordId = sel.getAttribute('data-wordid');
          const newTarget = sel.value;
          if (wordId && newTarget) {
            StorageService.setWordLearningTarget(wordId, newTarget, { preserveHistory: true });
            this.renderView();
          }
        });
      });

      // 単語削除
      this.container.querySelectorAll('.btn-delete-item').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-id');
          if (id && confirm('この単語を削除しますか？')) {
            StorageService.deleteVocabularyItem(id);
            this.renderView();
          }
        });
      });
    }

    // --- バックアップタブの処理 ---
    if (this.state.subTab === 'backup') {
      const csvBtn = this.container.querySelector('#btn-export-csv');
      if (csvBtn) {
        csvBtn.addEventListener('click', () => {
          const csv = StorageService.exportVocabularyCSV();
          const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `mongol_vocab_${new Date().toISOString().slice(0, 10)}.csv`;
          a.click();
          URL.revokeObjectURL(url);
        });
      }

      const jsonBtn = this.container.querySelector('#btn-export-json');
      if (jsonBtn) {
        jsonBtn.addEventListener('click', () => {
          const jsonStr = StorageService.exportAllDataJSON();
          const blob = new Blob([jsonStr], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `mongol_app_backup_${new Date().toISOString().slice(0, 10)}.json`;
          a.click();
          URL.revokeObjectURL(url);
        });
      }
    }
  }
}
