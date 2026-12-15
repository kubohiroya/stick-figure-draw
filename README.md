# 棒人間ポーズメーカー（stick-figure-draw）

ブラウザだけで動く、棒人間のポーズをつくってPNG画像にするアプリです。
TurboWarp紙芝居のワークショップで、生成AIに渡す「ポーズの下絵」を作るために使います。

## 使いかた

1. `index.html` をブラウザ（Edge、Chromeなど）で開きます。インストールやビルドは要りません。
2. 色のついた丸をドラッグして、ポーズを作ります。
   - 紫（腰）：体全体を動かす
   - 黄（首・頭）：上半身や頭を傾ける
   - オレンジ（肘）・赤（手）
   - 緑（膝）・青（足）
3. 「ポーズ1」〜「ポーズ4」を選んで、4つまでポーズを作れます。
4. 編集画面の右上にあるダウンロードアイコンを押すと、選んでいるポーズを PNG で保存できます。標準のファイル名は `pose1.png`〜`pose4.png` です。
5. 「画像をコピー」を押すと、画像をクリップボードにコピーします。生成AIの入力欄で Ctrl＋V を押すと、貼り付けられます。

### ダウンロードするファイル名を指定する

`index.html?filename=決めポーズ.png` で開くと、どのポーズを選んでも保存名は `決めポーズ.png` になります。`.png` は省略できます。URL にほかの設定がある場合は、`index.html?embed=1&slots=1&filename=決めポーズ.png` のように `&` で追加します。

ファイル名に `&` や `#` などが含まれる場合は、JavaScript の `url.searchParams.set('filename', '手児奈 & 太郎.png')` などで値をエンコードしてください。空欄、パス、先頭や末尾がピリオドの名前、使用できない記号や予約名、拡張子を含めて UTF-8 で 255 バイトを超える名前は標準のファイル名に戻ります。

## 仕様

- 出力画像は 720×720 ピクセル、白い背景に黒い線の棒人間です。編集用の色つきの丸は画像に入りません。
- 骨の長さは変わりません。肘を動かすと手も一緒に動きます。
- 「気をつけ」「万歳」「両手横」「走る」のサムネイルを押すと、選択中のポーズがその形に変わります。
- サムネイルの下には、左から「一つ戻す（Ctrl＋Z）」「左右反転する」「最初のポーズに戻す」のアイコンがあります。サムネイルやアイコンにマウスを重ねるか、Tab キーで移動すると説明が表示されます。
- 表示言語を指定する場合は、URL に `?lang=ja`（日本語）、`?lang=en`（英語）、`?lang=ja-hira`（ひらがな）を付けます。画面上に言語選択欄はありません。
- 作ったポーズはブラウザ（localStorage）に保存され、ページを開き直しても残ります。
- 外部ライブラリやネットワーク接続は使いません。`index.html` 1ファイルで完結します（`package.json` と `tests/` はテスト用で、アプリには不要です）。

## 他のページに埋め込む（埋め込みモード）

ワークショップ用の専用画面などから、`<iframe>` で埋め込んで使えます。クエリを付けずに開いたときは、これまでどおりの単独アプリです。

```html
<iframe
  id="pose"
  src="https://<配置先>/index.html?embed=1&slots=1&ws=tekona-ws40&parentOrigin=https%3A%2F%2Fparent.example.org"
  width="900"
  height="760"
  allow="clipboard-write"
></iframe>
```

| クエリ | 意味 |
| --- | --- |
| `embed=1` | 埋め込み表示（見出しを省き、「決定して画像をコピー」ボタンを出す）。postMessage 通信を有効にする。 |
| `slots=1`〜`4` | 編集できるポーズの数（既定 4、範囲外は 4）。`1` のときはポーズ切りかえタブを出さない。 |
| `filename` | ダウンロード時のファイル名。単独表示でも使用可能。親ページへの PNG 送信やポーズの保存先には影響しません。 |
| `parentOrigin` | 親ページのオリジン（例 `https://parent.example.org`）。省略時は自分と同じオリジンのみ。`*` や不正な値のときは通信しない。 |
| `lang` | 表示言語。`ja`（日本語・漢字かな混じり）、`en`（English）。省略時は、旧版で保存した言語、なければブラウザの言語（日本語なら`ja`、それ以外は`en`）。不正な値は無視されます。`ja-hira`（ひらがな）は、このクエリで指定したときだけ使われます。 |
| `ws` | ワークショップID（`[A-Za-z0-9_.-]{1,64}`）。保存キーを `stick-figure-draw:<ws>:state` に分ける。省略時は、単独利用では従来のキー（`stickman-pose-maker-v1`）、`embed=1` では `stick-figure-draw:default:state`（単独利用のデータを上書きしない）。不正な値のときは保存しない。 |

- 「決定して画像をコピー」を押すと、親ページに PNG を送信し、同じ画像をクリップボードにコピーします。iframe 内でコピーするには親側で `allow="clipboard-write"` が必要です。
- コピーできない環境でも、ポーズは親ページに送信されます。表示された画像を右クリック（長押し）してコピーするか、編集画面右上からダウンロードできます。
- 親ページがない場合や `parentOrigin` の形式が不正な場合は、警告と「画像をコピー」ボタンを表示します。

## 通信仕様（postMessage 契約 v1）

すべてのメッセージは次の形の封筒です。

```js
{ protocol: 'stick-figure-draw', version: 1, type, requestId?, payload? }
```

- スロット番号は 1 はじまり（`slot: 1` ＝ ポーズ1 ＝ `pose1.png`）。
- 子（このアプリ）は `event.origin === parentOrigin` かつ `event.source === window.parent` のメッセージだけを受けつけ、それ以外は黙って捨てます。
- 子から親へは必ず `postMessage(msg, parentOrigin)`（明示的な targetOrigin）で送ります。
- 親から子への要求には `requestId`（1〜200文字の文字列）が必須です。応答には同じ `requestId` が付きます。
- 形式が正しくない要求には `error`（`code: 'invalid-message'`）を返します（`requestId` が読めればそれを付けます）。

### 子 → 親

| type | payload | いつ |
| --- | --- | --- |
| `ready` | `{ slots, capabilities: ['export','get-state','set-state','reset','confirm'] }` | 読みこみ完了時（`requestId` なし） |
| `exported` | `{ slot, png: Blob, width: 720, height: 720 }` | `export` への応答 |
| `confirm` | `{ slot, png: Blob, width: 720, height: 720 }` | 利用者が「決定して画像をコピー」を押したとき（`requestId` なし）。何度でも送られる（再編集→再確定） |
| `state` | `{ state }` | `get-state` / `set-state` / `reset` への応答 |
| `error` | `{ code, message }` | 要求の失敗、または起動時の設定エラー |

`png` は `image/png` の Blob、720×720 ピクセル、白背景に黒線で、編集用の色つきハンドルは入りません（ダウンロードと同じ `exportCanvas()` で作ります）。

`state` の形：

```js
{
  current: 1, // 選択中のスロット（1〜slots）
  poses: [ // slots 個
    { x: 360, y: 400, spine: -90, head: 0, armL: [195, 0], armR: [165, 0], legL: [97, 0], legR: [83, 0] },
  ],
}
```

`x`,`y` はこしの位置（0〜720）、ほかは角度（度）です。

### 親 → 子

| type | payload | 応答 |
| --- | --- | --- |
| `export` | `{ slot? }`（省略時は選択中） | `exported` |
| `get-state` | なし | `state` |
| `set-state` | `{ state: { poses: [...1〜slots個], current? } }` | `state`（反映後）。先頭から順に置きかえる。「一つ戻す」で戻せる |
| `reset` | なし | `state`（全スロットを「気をつけ」に戻し、戻す履歴も消す） |

### error の code

| code | 意味 |
| --- | --- |
| `invalid-message` | 封筒の形式・`protocol`・`version`・`requestId`・`type`・`payload` が不正 |
| `invalid-slot` | `export` の `slot` が 1〜slots の整数でない |
| `invalid-state` | `set-state` の `state` が不正（数でない値、範囲外の位置、ポーズ数の過不足など）。状態は変わらない |
| `export-failed` | PNG を作れなかった |
| `invalid-ws` | `ws` が不正で保存できない（起動時、`requestId` なし） |

### 親ページ側の例

```js
const frame = document.getElementById('pose');
const childOrigin = new URL(frame.src).origin;
let seq = 0;
const pending = new Map();

window.addEventListener('message', (e) => {
  if (e.origin !== childOrigin || e.source !== frame.contentWindow) return;
  const m = e.data;
  if (!m || m.protocol !== 'stick-figure-draw' || m.version !== 1) return;
  if (m.requestId && pending.has(m.requestId)) {
    pending.get(m.requestId)(m);
    pending.delete(m.requestId);
  } else if (m.type === 'confirm') {
    usePoseImage(m.payload.png); // Blob（image/png, 720×720）
  }
});

function request(type, payload) {
  const requestId = 'r' + ++seq;
  frame.contentWindow.postMessage({ protocol: 'stick-figure-draw', version: 1, type, requestId, payload }, childOrigin);
  return new Promise((resolve) => pending.set(requestId, resolve));
}

// 例：いまのポーズを画像でもらう
// const { payload } = await request('export'); payload.png
```

## テスト（開発者むけ）

アプリ本体はビルド不要です。ブラウザテストだけ Node.js 22 以上と Playwright を使います。

```sh
npm ci
npx playwright install --with-deps chromium
npm test
```

テストはローカルに3つのオリジン（子・親・無関係）を立て、単独モードの非退行（4ポーズ、Undo、反転、保存、コピー）、埋め込みモードの確定→PNG受領→再編集、不正origin・不正sourceの破棄、不正入力の拒否、再読み込み後の状態復元、PNGの内容（720×720、ハンドル色なし）を確認します。GitHub Actions でも同じテストを実行します。

## ライセンス

[Mozilla Public License 2.0](LICENSE)
