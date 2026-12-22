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
npm run serve
```

[ローカルで開く](http://127.0.0.1:8000/) → 「散策を始める」→「出発」→ 音声を聞き、「会話モード」で「なぜ太鼓門と呼ぶの？」と質問します。初回はモデル取得に時間がかかります。マイクと実測位は HTTPS または localhost で使用します。ファイルの直接オープンでは Worker を使えません。

| 設定例 | 言語 | 地点 | コース | 確認できること |
| --- | --- | ---: | ---: | --- |
| [松本城](examples/gates.json) | 日本語 | 2 | 1 | 太鼓門から黒門前まで約99 mの最小例 |
| [新宿御苑](examples/garden.json) | 日本語・英語 | 5 | 1 | 池と庭園を巡る往復、帰路の案内、読みと発音 |
| [甲府城と小江戸甲府花小路](examples/castle.json) | 日本語 | 9 | 2 | 異なる入口、共通の終点、自動案内を抑える地点 |

これらは試験用の短いコースです。既存の公開ガイドと地点数・演出は異なります。経路は資料に基づく概略で、現地踏査は未実施です。通行規制・開閉・立入範囲は現地の案内を優先してください。

## 新しい場所を作る

```sh
node scripts/init.mjs "松本城"
# ChatGPT または制作者が一次資料を確認し site.json を埋める
npm run check
npm run build
npm run serve
```

`init` は既存ファイルを上書きせず、地名と施設IDの入った下書きを作成します。施設を調査するのは ChatGPT または制作者です。コマンドだけでは座標・通行可否・歴史を自動決定しません。

- 座標は WGS84 の経度、緯度の順です。地点のピンと、経路上で立ち止まれる場所を分けます。見学場所や安全性を判断できない地点は `radius: null` で自動案内を止めます。歩ける根拠のない経路を補作しません。
- 日本国内では国土地理院の標高タイルを取得し、不足する場合は別の解像度を照合します。ローカルの標高グリッドも使えます。取得失敗時に黙って平面化することはありません。明示した平面図では画面にも表示します。
- 施設の名前と読み、別名、質問、出典、歩行線を差し替えて再ビルドすると、音声辞書と検索索引が更新されます。季節は日本時間の月から選びます。樹木と建物は模式図です。個別の航空写真、推定天守、断面図、任意の Qwen は含みません。
- 出力先は `dist/` です。配信にはこの中のファイルを使用します。設定内容はブラウザで読めます。秘密情報や個人の記録を入れないでください。
- `npm run skill` は同梱版を `bundle/build-3d-guide/` に組み立てます。再実行時は別の新規出力先を `npm run skill -- ../export/build-3d-guide` のように指定できます。配布用にはこの生成ディレクトリを使います。ビルド済みモデルや作業中の site.json は含みません。共通コードを更新したら同梱版を作り直してください。

## 音声とデータの扱い

日本語は chibi-asr → 地点・別名・文脈に沿う案内カードの選択と Ruri v3 30M による意味検索 → chibi-yomi と chibi-tts で音声を都度生成します。日英版の英語は Moonshine Tiny、名前・別名と質問の照合、Kitten TTS 2 Nano を使います。資料で答えられない質問は聞き返すか不明と伝えます。

モデル・辞書・実行環境は [音声資産一覧](scripts/voice-assets.json) に記録したハッシュで検証します。[新宿御苑版の配信資産](https://github.com/afjk/gyoen-guide/tree/4298f4372dcffa1175dfd7a8d474d65472786d53/dist) を基に施設依存の語彙や保存キーを差し替えます。英語は Kitten の CMU 辞書も参照します。取得できなければビルドを止めます。取得済み資産の格納先は `GUIDE_CACHE`、検証済み配信物を直接使う場合は `GUIDE_ASSETS`、英語辞書は `GUIDE_CMU` で指定できます。

配信物の目安は日本語版約80 MiB、日英版約126 MiBです。全ファイルの合計で、初期画面の通信量とは異なります。訪問者は同一サイトから必要なファイルを取得し、音声認識・回答選択・音声合成・測位判定は端末上で実行します。完全なオフライン起動は保証しません。各モデルの出典・ライセンス、地図データの提供者、個別資料は画面の情報ボタンから確認できます。再配布時は元の表示とライセンスファイルを保持してください。

## 確認する

| URL の末尾 | 用途 |
| --- | --- |
| `?gps=sim` | 「GPS模擬開始」で仮想位置を入力。実測位と同じ到着判定を使用 |
| `?feedback=1` | 端末内の施設別セッションログ、無音記録、復旧・再生、JSON保存。録音・質問文・位置を除外 |
| `?lang=en&stop=1` | 日英版の英語で最初の地点を表示 |
| `?route=short&gps=sim` | 新宿御苑のルートを開き、手動で模擬測位を開始 |

```sh
npm test
GUIDE_TEST_GSI=1 npm test
# 以降はビルド済みの dist/ が必要
node tests/voice.mjs
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node tests/browser.mjs
node tests/browser-voice.mjs
```

通常のテストはネットワーク不要です。地理院の実データ試験は環境変数で有効にします。ブラウザは `CHROMIUM` で実行ファイルを指定できます。地図試験には `SOFTWARE_MAP=1` で Canvas、`SWIFTSHADER=1` でソフトウェア WebGL も指定できます。音声試験では合成した発話を仮想マイクに流します。iPhone 実機の権限、録音・聴取、方位、現地の通行は別途点検します。
