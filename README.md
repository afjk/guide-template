# guide-template

地名から、立体地図を見ながら歩いて音声で質問できるガイドを作るための共通実装です。[新府城](https://github.com/afjk/shinpu-guide)、[新宿御苑](https://github.com/afjk/gyoen-guide)、[甲府城](https://github.com/afjk/kofu-guide)での制作経験を基にしています。

## ChatGPT で使う

「3D観光ガイド制作」を選択して、例えば **松本城** とだけ入力します。ChatGPT が管理者の案内図や通行情報を調べ、歩く範囲、地点、質問と回答、出典を用意します。地図と音声の生成・試験を行い、本人限定の Studio プレビューを作る手順です。場所を特定できない場合は所在地を確認します。

- [制作手順](skills/build-3d-guide/SKILL.md) と [施設データの仕様](skills/build-3d-guide/references/site-data.md)
- [現地での点検](skills/build-3d-guide/references/field-checks.md)

新しい施設は独立した作業先で作ります。ここに施設ごとの非公開データを追加したり、既存版を上書きしたりする必要はありません。一般公開や共有範囲の変更は依頼された場合だけ行います。

## サンプルを動かす

Node.js 24 以上、npm、curl が必要です。通常のビルドには npm の追加パッケージは不要です。初回の資産取得と、地理院タイルを使うビルドにはインターネット接続が必要です。

```sh
git clone https://github.com/afjk/guide-template.git
cd guide-template
npm run check -- examples/gates.json
npm run build -- examples/gates.json
npm run verify -- examples/gates.json
npm run serve
```

[ローカルで開く](http://127.0.0.1:8000/) で「航空写真」に切り替え、「見どころ」で「黒い」を検索します。地図の14番「大天守」を選び、「会話モード」で「松本城は何階建て？」と質問してみてください。初回はモデル取得に時間がかかります。マイクと実測位は HTTPS または localhost で使用します。ファイルの直接オープンでは Worker を使えません。

| 設定例 | 言語 | 地点 | コース | 確認できること |
| --- | --- | ---: | ---: | --- |
| [松本城](examples/gates.json) | 日本語・英語 | 16 | 3 | 絵地図と航空写真、天守群、現地写真と古写真、日英各82問 |
| [新宿御苑](examples/garden.json) | 日本語・英語 | 5 | 1 | 池と庭園を巡る往復、帰路の案内、読みと発音 |
| [甲府城と小江戸甲府花小路](examples/castle.json) | 日本語 | 9 | 2 | 異なる入口、共通の終点、自動案内を抑える地点 |

松本城は公式資料と照合した制作例です。堀を巡る約1,068 m、水辺を歩く約434 m、本丸庭園へ進む有料区間を含む約348 mから選べます。新宿御苑と甲府城は自動試験用の抜粋で、既存の公開ガイドと地点数・演出が異なります。経路は資料に基づく概略で、現地踏査は未実施です。通行規制・開閉・立入範囲は現地の案内を優先してください。

## 新しい場所を作る

```sh
node scripts/init.mjs "松本城"
# ChatGPT または制作者が一次資料を確認し site.json を埋める
npm run check
npm run build
npm run verify
npm run serve
```

`init` は既存ファイルを上書きせず、地名と施設IDの入った下書きを作成します。施設を調査するのは ChatGPT または制作者です。コマンドだけでは座標・通行可否・歴史を自動決定しません。

- 座標は WGS84 の経度、緯度の順です。地点のピンと、経路上で立ち止まれる場所を分けます。見学場所や安全性を判断できない地点は `radius: null` で自動案内を止めます。歩ける根拠のない経路を補作しません。
- 日本国内では国土地理院の標高タイルを取得し、不足する場合は別の解像度を照合します。ローカルの標高グリッドも使えます。取得失敗時に黙って平面化することはありません。明示した平面図では画面にも表示します。
- 施設の名前と読み、別名、質問、出典、歩行線を差し替えて再ビルドすると、音声辞書と検索索引が更新されます。季節は日本時間の月から選びます。樹木と建物は模式図です。松本城の天守群や門は軽量な模式図で、実測復元ではありません。施設専用の表現を他の場所に流用しないでください。
- 航空写真は地理院タイルを既定とし、施設の範囲に合わせて切り出したオルソ画像も使えます。撮影時期・利用条件を確認し、橋や門などを絵地図と照合します。地点ごとに出典と説明を付けた写真も登録できます。
- `check` は設定の検査、`build` は開発中の試走も可能な生成工程です。通常の納品前には `verify` で、2地点だけの試走、エリア別目次の欠落、英語・実標高・航空写真・質問の不足、配信物との不一致などを検出します。合格後も公式図と突き合わせ、主要な見どころと歩行経路に漏れがないか確認します。場所に応じて地点数を決めます。
- 出力先は `dist/` です。配信にはこの中のファイルを使用します。設定内容はブラウザで読めます。秘密情報や個人の記録を入れないでください。
- `npm run skill` は同梱版を `bundle/build-3d-guide/` に組み立てます。再実行時は別の新規出力先を `npm run skill -- ../export/build-3d-guide` のように指定できます。配布用にはこの生成ディレクトリを使います。ビルド済みモデルや作業中の site.json は含みません。共通コードを更新したら同梱版を作り直してください。

## 音声とデータの扱い

日本語は chibi-asr → 地点・別名・文脈に沿う案内カードの選択と Ruri v3 30M による意味検索 → chibi-yomi と chibi-tts で音声を都度生成します。日英版の英語は Moonshine Tiny、名前・別名と質問の照合、Kitten TTS 2 Nano を使います。資料で答えられない質問は聞き返すか不明と伝えます。

モデル・辞書・実行環境は [音声資産一覧](scripts/voice-assets.json) に記録したハッシュで検証します。[新宿御苑版の配信資産](https://github.com/afjk/gyoen-guide/tree/4298f4372dcffa1175dfd7a8d474d65472786d53/dist) を基に施設依存の語彙や保存キーを差し替えます。マイク・読み上げ・音声診断の3ファイルはテンプレート内の `scripts/voice-overrides/` を優先し、[新府城のiOS対策](https://github.com/afjk/shinpu-guide/commit/690108b088b014374ca050030c74482972f6892e) を既存の御苑版の処理に移植しています。iOSでAudio Session APIが利用可能な場合、案内前にマイクを解放してメディア再生へ切替え、終了後に自動再取得します（`?audio=legacy` で従来経路を比較可能）。iPhoneでの物理的な音量・出力先は新規ガイドごとに確認してください。英語は Kitten の CMU 辞書も参照します。取得できなければビルドを止めます。取得済み資産の格納先は `GUIDE_CACHE`、検証済み配信物を直接使う場合は `GUIDE_ASSETS`、英語辞書は `GUIDE_CMU` で指定できます。

### 日本語の雑談（端末内生成・試験版）

新府城ガイドで確認済みの[追加学習済みMeguru-30M](https://github.com/afjk/shinpu-guide/commit/b5be2105e9879adb05c15e31e3ebde3c5d50d841)を共通化しました。日本語のページ起動時に約32 MBのモデルをバックグラウンドで取得・初期化し、ページ表示中は保持します。訪問者の天気・景色への感想などに短い会話文を生成します。資料にある質問、地点指定、散策案内は従来の検索・資料経路を優先し、雑談では選択地点や散策コースを変更しません。英語は既存の案内・会話処理を維持し、この雑談モデルを初期化しません。低メモリ端末では `?social=0` で従来の会話経路を利用できます。

モデルは新府城の固定コミットからビルド時に取得し、SHA-256を検証します。重みはStudio向けに3分割し、端末内で復元します。約32 MBは配信サイズであり、展開後のFP32重みバッファだけで約150 MiBを使用します（他のモデルや実行時バッファは別途）。英語にも対応したモデルではありません。学習データ・出典・ライセンスはビルド出力の `social-model/SOURCES.txt`・`LICENSE.txt` を確認してください。会話モデルは試験版であり、誤った返答が生じる場合があります。

配信物の目安は日本語版約110 MiB、日英版約156 MiBです。全ファイルの合計で、初期画面の通信量とは異なります。訪問者は同一サイトから必要なファイルを取得し、音声認識・回答選択・音声合成・測位判定は端末上で実行します。完全なオフライン起動は保証しません。各モデルの出典・ライセンス、地図データの提供者、個別資料は画面の情報ボタンから確認できます。再配布時は元の表示とライセンスファイルを保持してください。

## 地図と現地ガイド

- 「等高線」は絵地図・航空写真のどちらにも重ねられます。切り替えても表示状態を保ちます。実標高がない場合や高低差がない場合には表示しません。
- 「現地ガイド」で明確に範囲外と分かった場合は測位を終了し、Google マップに施設を表示します。松本城では公園南口と太鼓門への徒歩経路を選べます。地図には施設の固定座標、経路には目的地だけを指定します。通常の閲覧、GPS模擬、位置情報の許可拒否、範囲内か判断できない測位では外部地図を読み込みません。
- 施設ごとに `accessMap.center` と `accessMap.entrances` を[地点IDで設定](skills/build-3d-guide/references/site-data.md)します。範囲の判定には施設の外周と散策路を使い、測位誤差と6 mの余裕を見込みます。外周を省略した場合は地図の矩形を使います。

## 確認する

| URL の末尾 | 用途 |
| --- | --- |
| `?gps=sim` | 「GPS模擬開始」で仮想位置を入力。実測位と同じ到着判定を使用 |
| `?feedback=1` | 端末内の施設別セッションログ、無音記録、復旧・再生、JSON保存。録音・質問文・位置を除外 |
| `?lang=en&stop=1` | 日英版の英語で最初の地点を表示 |
| `?layer=aerial` | 航空写真から開始 |
| `?stop=tenshu` | 松本城の大天守と関連質問を開く |
| `?route=short&gps=sim` | 松本城の短い水辺のルートを開き、手動で模擬測位を開始 |

```sh
npm test
GUIDE_TEST_GSI=1 npm test
# 以降はビルド済みの dist/ が必要
node tests/voice.mjs
GUIDE_TEST_DIST=dist node --test tests/audio-routing.test.mjs
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node tests/browser.mjs
node tests/browser-voice.mjs
node tests/browser-social.mjs
```

通常のテストはネットワーク不要です。地理院の実データ試験は環境変数で有効にします。ブラウザは `CHROMIUM` で実行ファイルを指定できます。地図試験には `SOFTWARE_MAP=1` で Canvas、`SWIFTSHADER=1` でソフトウェア WebGL も指定できます。音声試験では合成した発話を仮想マイクに流します。iPhone 実機の権限、録音・聴取、方位、現地の通行は別途点検します。

## 松本城の画像と出典

このガイドは、[長野県林務部による空中写真撮影成果のオルソ画像（令和6年度撮影）](https://www.geospatial.jp/ckan/dataset/ortho-r6)を改変して利用しています。長野県、[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。松本市3・D5-c0の範囲を切り出し、緯度経度に再投影しました。地形は[国土地理院の標高タイル](https://maps.gsi.go.jp/development/ichiran.html)を加工。道・建物等は [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)（[ODbL](https://opendatacommons.org/licenses/odbl/1-0/)）を加工。詳しい資料、変更内容、注意事項は[松本城の設定](examples/gates.json)の `sources` と画面の情報ボタンにまとめています。

地点の写真は Wikimedia Commons から取得し、縮小・WebP変換しました。変換後も表の各画像の利用条件に従います。

| 掲載地点 | 原典 | 作者・時期 | 利用条件 |
| --- | --- | --- | --- |
| [内堀・南の眺め](examples/photos/inner.webp) | [松本城天守１.jpg](https://commons.wikimedia.org/wiki/File:%E6%9D%BE%E6%9C%AC%E5%9F%8E%E5%A4%A9%E5%AE%88%EF%BC%91.jpg) | Hiroaki Kikuchi · 2024 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [天守西側の石垣](examples/photos/west.webp) | [Matsumoto_Matsumoto-jo_05.jpg](https://commons.wikimedia.org/wiki/File:Matsumoto_Matsumoto-jo_05.jpg) | Zairon · 2019 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [太鼓門](examples/photos/taiko.webp) | [Matsumoto_Castle09n4592.jpg](https://commons.wikimedia.org/wiki/File:Matsumoto_Castle09n4592.jpg) | 663highland · 2010 | [CC BY 2.5](https://creativecommons.org/licenses/by/2.5/) |
| [松本城保存の功労者](examples/photos/hozon.webp) | [Matsumoto_Castle_Old_Photograph.jpg](https://commons.wikimedia.org/wiki/File:Matsumoto_Castle_Old_Photograph.jpg) | 松本城管理事務所所蔵 · Unknown · 1903年以前 / before 1904 | Public domain |
| [本丸御殿跡](examples/photos/honmaru.webp) | [Matsumoto_Cstl_inside_Honmaru.jpg](https://commons.wikimedia.org/wiki/File:Matsumoto_Cstl_inside_Honmaru.jpg) | Taro Nagoya（名古屋太郎） · 2013 | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| [清正公駒つなぎの桜](examples/photos/sakura.webp) | [松本城桜1.jpg](https://commons.wikimedia.org/wiki/File:%E6%9D%BE%E6%9C%AC%E5%9F%8E%E6%A1%9C1.jpg) | Taka1 · 2018 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [乾小天守](examples/photos/inui.webp) | [Matsumoto_Castle5.jpg](https://commons.wikimedia.org/wiki/File:Matsumoto_Castle5.jpg) | MOILIP · 2009 | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| [大天守](examples/photos/tenshu.webp) | [Matsumoto_Castle_1-1.jpg](https://commons.wikimedia.org/wiki/File:Matsumoto_Castle_1-1.jpg) | 柑橘類 · 2007 | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
