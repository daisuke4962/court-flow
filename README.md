# Court Flow

テコンドーのオープン大会を、本部のパソコン1台で運営するアプリです。エントリーの取り込みから、カテゴリ分け、抽選とトーナメント表、タイムスケジュール、当日の進行（各コートの結果入力、待機所、会場モニター、呼び出しの読み上げ）、入賞者・試合結果・賞状の印刷まで、ひと通りできます。

- **インストールして開けばすぐ使えます。** アカウントもサーバーの契約もいりません。
- **会場のWi-Fiだけで動きます。** インターネットは要りません（会場の外へ進み具合を見せるときだけ使います）。
- 非公式・練習寄りの大会のためのものです。Windows 用です。

[English below](#english)

---

## はじめに：インストール

1. [最新版のページ](https://github.com/daisuke4962/court-flow/releases/latest)から `CourtFlow-Setup-<版>.exe` をダウンロードして開きます（ほかの2つのファイルはアプリ自身が使うものです）。
2. 「WindowsによってPCが保護されました」と出たら、「詳細情報」→「実行」を押します。署名にお金がかかるため署名をしていないので、最初の一度だけ出ます。
3. デスクトップの **Court Flow** から開きます。
4. 初めて開いたとき、Windows が「ネットワークへのアクセスを許可しますか」と尋ねます。**「プライベート ネットワーク」にチェックを入れて許可**してください。これを許可しないと、コートや待機所の端末がつながりません。

> 会場の Wi-Fi が「パブリック ネットワーク」になっていると、端末からつながらないことがあります。Windows の設定 →「ネットワークとインターネット」→ その Wi-Fi のプロパティで「プライベート ネットワーク」に切り替えてください。

インターネットのないパソコンには、`.exe` を USB メモリで運んで入れられます。

## 大会の準備（前日まで）

左のメニューを上から順に進めます。

1. **大会設定**：大会名、日程とコート数、試合時間、結果を入力する場所など。前の大会の結果があれば、「前の大会の実績から合わせる」で、実際にかかった1試合・1人の時間を使えます。
   **チェックリスト**：会場・電子防具・メダル・救急箱など、準備から片付けまでの確認表です。アプリの準備（エントリー、抽選、予定表の公開、賞状、バックアップ）が済んだかと、要るメダルの数も出ます。表は書き換えられ、次の大会に印を外して引き継がれます。
2. **エントリー**：申込みの表（Excel・CSV）を読み込むか、手で入れます。選手の国籍（JPN などの3文字）と地域の列があれば、それも読みます（審判の割り当てに使います。空でもかまいません）。
3. **カテゴリ**：年齢・性別・体重などでカテゴリを作り、選手を振り分けます。人数の少ないカテゴリの統合もここで。
4. **抽選・トーナメント表**：シードを決めて抽選し、確定します。同じ所属の選手は離して組まれます。
5. **タイムスケジュール**：カテゴリをコートに割り当て、予定時刻を出します（自動で組むこともできます）。公開すると試合番号が決まります。セコンドを登録する大会では、大会設定で「セコンドの重なりを避ける」を選び、所属ごとのセコンドの人数を入れると、同じ所属の試合が別のコートで同時に進まないように組みます（キョルギとプムセの両方。避けきれない重なりは画面に出ます）。自動で組む仕組みは [タイムスケジュールはどう作られるか](docs/timetable.md) で解説しています。
6. **端末と画面**：コート・待機所の端末用の QR コードと、係ごとの **手順カード** を印刷します。**係の割り当て表**に、だれがどの係をするか（仕事と時間）を書いておくと、係ごとに並べて印刷でき、手順カードにも名前が出ます。
7. **印刷・書き出し**：トーナメント表、出場者一覧、コート別の時間などを印刷します。

**前日に練習できます。** 右上の「大会の記録」→「練習用の大会」で、大会のコピーを作って開きます。係の人がいつもの端末で結果の入力や到着の記録を試せます。本番の記録は変わりません。終わったら「本番の記録に戻る」を押します。

### スタッフ端末の登録

1. 本部の「端末と画面」で、大会名と担当を確認して **端末1台につき1枚** のQRコードを配ります。同じ担当で2台以上使う場合は「端末を追加」を押します。QRコード一覧と手順カードには同じ端末番号が印刷されます。
2. 本部と同じWi-Fiにつなぎ、通常のブラウザーで読み取ります。最初に開いたブラウザーに登録され、次回は同じブラウザーで同じコードを読み取れます。未登録のコードは担当者だけに渡してください。
3. 端末の紛失・交換、ブラウザーの変更、サイトデータの消去、本部の接続先アドレス変更などで再登録が必要な場合は、端末番号を確認して「再発行」を押します。その端末だけが切断され、古いコードは使えなくなります。余分な端末は「削除」できます。「この大会の全端末を再発行」は全員のコードを変更します。

**旧版から更新したときはスタッフ用QRコードと手順カードを印刷し直してください。** 旧共通キーは使用できません。練習用のコピーも独立した大会です。大会を切り替えると端末は切断されるので、開いた大会のコードを読み取ってください。元の大会を開き直すと、その大会で登録済みのブラウザーを引き続き使えます。

| 担当 | 入力できる内容 |
| --- | --- |
| コート | 担当コートの到着と結果・得点・取り消し。結果入力が本部のみのときは到着だけ |
| 待機所 | 全コートの到着 |
| 受付 | 担当窓口の来場・計量。窓口が1つの日は受付1が担当。計量の例外承認は本部のみ |
| 表彰 | 表彰済みの記録・取り消し |

どの担当も本部を呼び出し、自分の端末からの呼び出しを終了できます。担当は本部が発行したコードで決まります。観客用のQRコードには端末登録は不要です。

端末の秘密キーはブラウザーに、登録用コードと認証情報のハッシュは本部のデータフォルダー内の `<大会記録名>.staff.json` に保存されます。USBの大会バックアップには含まれません。別のPCに復元した場合は新しいQRコードを配ってください。会場内の通信は暗号化されないため、運営側が管理する信頼できるWi-Fiを使ってください。

## 大会当日

- 朝、Court Flow を開き、右上で今日の大会が開いていることを確かめます。
- **USB メモリを差してバックアップ**を設定します（「大会の記録」→ バックアップ）。右上のバックアップの印が緑なら、変更のたびにコピーされています。
- 各コート・待機所・受付の係に手順カードを配り、端末で QR コードを読み取ってもらいます。端末は本部のパソコンと同じ Wi-Fi につなぎます。
- **受付**では、来た選手を名前や所属で探して「来場」を押します（道場ごとにまとめて押すこともできます）。計量を行う大会では体重も入れ、カテゴリの範囲外は本部の「受付」に赤で出ます。カテゴリを移すか、そのまま出場を認めるかは本部で決めます。来なかった選手は、本部の「受付」→「まだ」から棄権にできます。計量は大会設定の「受付と計量」で、行うかどうかを選べます（初めは行いません）。
- **ランダム計量**（本部の「受付」→「ランダム計量」）：WT 競技規則 第9条2項のランダム計量を、コンピューターの抽選で行います。上限のある個人のキョルギの階級ごとに、出場人数に応じた人数を選びます（33人以上は20%〔端数は切り上げ〕、17〜32人は6人、9〜16人は4人、4〜8人は2人、3人以下はなし）。TD（技術代表）が人数を決める大会は、「すべて同じ人数」か「階級ごとに決める」に変えられ、ルールと違う人数で選んだ階級には「TD の判断」と残ります。
  - 抽選の対象は、棄権していない選手です（受付で計量する大会は、範囲外のまま認められていない選手を除きます）。上限のない最重量級と団体戦は行いません。
  - 許容は階級の上限の5%増しまで（大会設定の計量の許容も足します）で、軽すぎは確かめません。体重を入れると合格か超過かが出ます。来なかった選手と超過した選手は「失格にする」で棄権にでき、相手は不戦勝になります（自動では失格にしません）。
  - 抽選の時刻・対象・選ばれた選手は大会の記録に残ります。だれかを計量したあとは、その階級を選び直せません。対象者の一覧を印刷して、掲示や計量に使えます。
- 受付が混む大会は、本部の「受付」→「受付の窓口」で**窓口を2〜10に分けられます**。カテゴリ別か所属別かを選び、人数がそろうように自動で分けたあと、手で移すこともできます。両方の種目に出る選手は、その日いちばん早く始まるカテゴリの窓口で受け付けます。各窓口の端末には受け持ちの選手だけが並び、検索ではほかの窓口の選手も見つかります（「受付2の窓口」と印が付きます）。窓口ごとの QR コードと手順カード、会場に貼る案内（窓口の番号と受け持ち）を印刷でき、選手のスマホの「探す」にも自分の窓口が出ます。
- **会場モニター**は「端末と画面」の「開く」で表示します。パソコンに2台目の画面（プロジェクターやテレビ）がつながっていれば、そちらに全画面で出ます。F11 で全画面の切り替え、Esc で戻ります。別のパソコンやテレビのブラウザで表示することもできます。
- 待機所の画面と本部の「試合と結果」では、来ていない選手を **🔊 呼び出し** で読み上げられます（Windows の音声を使います）。
- **本部とのやりとり**：係の端末の「📣 本部を呼ぶ」で、審判が足りない・機器の故障・けがなどを本部に知らせられます。本部の画面の上に赤く出て音が鳴り、「向かいます」「済み」で答えると係の端末にも出ます。本部は右上の「📢 お知らせ」から、係の端末全部に（選べば会場モニターとスマホのページにも）お知らせを出せます。
- **事故・けが**：会場での事故やけがを、時刻・だれ・どこで・何があったか・したこと（応急処置、救急車など）で書き残します。係の端末から「けが・体調不良」の呼び出しが来たら、その「記録する」からも書けます。印刷と CSV で、保険の請求や報告に使えます。この記録は本部のパソコンだけにあり、係の端末やスマホには送られません。
- **ドクターの診断**：事故・けがの記録に、ドクターの判断（継続可・ドクターストップ）、受診をすすめたか、ドクターの名前、診断を始めた時刻と判断した時刻、短い所見、どの試合だったかを残せます。記録には大会を通した番号が付きます。「診断記録票」を A4 で印刷し（1部、または主催者用とドクター用の2部。白紙もあります）、ドクターに所見と判断を書いて署名してもらいます。**署名した紙が原本**で、アプリはその記録を助けるだけです。医学的な判断はドクター、大会の運営の判断は主催者が行います。
  - ドクターストップのときは、その選手の**この先の試合と演技の一覧**が出ます。自動では何も変えず、本部が1つずつ確かめて反映します（その試合は相手の勝ち〔RSC か WDR〕、まだ結果のない出場は棄権、勝ち上がっている試合は「次の試合は棄権」の印を付けると、試合と結果の画面に「WDR で記録」が出ます）。係の端末や会場の画面には、今までどおり棄権と結果だけが届き、理由は届きません。
  - 署名入りの用紙が戻っていない記録は、事故・けがの画面の上に件数が出ます。CSV にはドクターの項目も入ります（書き出す前に、個人情報を含むことを確かめます）。
- 遅れが大きくなったら「タイムスケジュール」で組み直しの案を見られます。
- **審判の割り当て**：審判の配置に [Referee Flow](https://github.com/daisuke4962/referee-flow) を使う大会では、Referee Flow の「試合の読み込み先」に Court Flow のアドレス（同じパソコンなら `http://localhost:8790`）を入れると、試合の並びと進み具合を数秒ごとに読みます。会場の Wi-Fi の中だけで使え、会場の外へのリンクには出ません。
- **プムセの採点**：プムセの採点に [Poomsae Scoring](https://github.com/daisuke4962/poomsae-scoring)（0.5.0 以降）を使う大会では、「端末と画面」でそのコートに「端末を追加」し、増えたリンクを Poomsae Scoring に貼ると、点数で順位を付けるプムセの階級を選手と順番ごと読み込み、選手ごとの点数をここへ返します。同じ点のときは、Poomsae Scoring が WT の決め方（と再演技）で決めた順位で並びます。点数を受け取るのは組み合わせを確定したあとで、「結果を入力する場所」が「本部」だと受け取りません。
- **表彰**：カテゴリが終わると「表彰」に入賞者が出ます（先に終わった順）。表彰の係は端末の「呼び出し」で入賞者を呼び、「発表」で3位から順に読み上げ、メダルを渡したら「表彰済み」を押します。本部の「表彰」からは、そのカテゴリの賞状だけをすぐ印刷できます。要るメダルの数（全体・渡した・これから）も出ます。
- 終わったら「印刷・書き出し」で入賞者・**所属別の結果**（所属別メダル数と、所属ごとの全選手の順位）・試合結果・**賞状**を印刷し、CSV に保存します。

### 印刷について

アプリの中で「印刷する」を押すと、**PDF ができて PDF の画面（Edge など）で開きます**。そこで中身を確かめてから印刷するか、そのまま保存できます。作った PDF はメニューの「印刷したPDF」にも残ります。

**賞状**は「印刷・書き出し」→「賞状」で、印刷済みの賞状用紙に名前・順位などだけを印刷できます（白い紙に全部を印刷することもできます）。まず「目盛りつきの試し印刷」を普通の紙に印刷し、賞状用紙と重ねて各欄の位置を合わせます。印刷のときは**倍率を「実際のサイズ（100%）」**、用紙を画面と同じ大きさにしてください。

## 記録とバックアップ

- 大会の記録は `%APPDATA%\Court Flow\data` にあります（メニューの「記録のフォルダ」）。変更のたびにすぐディスクに書かれるので、パソコンやアプリが止まっても、開き直せば止まる前の状態に戻ります。
- アプリを更新しても記録は消えません。
- パソコンが壊れたときは、別のパソコンに Court Flow を入れ、「大会の記録」→「バックアップから戻す」で USB メモリのコピーを取り込みます。

## 更新

インターネットにつながっていれば、起動したときに新しい版がないか確かめ、あれば尋ねます。**勝手にダウンロードはしません。** 大会の最中なら「あとで」を選んでください。次に開いたときにまた尋ねます。メニューの「更新を確認」からも確かめられます。

## 困ったとき

- **「ポート 8790 が使われています」**：Court Flow がもう一つ動いています。そちらを閉じてください。
- **端末がつながらない**：端末が本部と同じ Wi-Fi か、ファイアウォールで「プライベート ネットワーク」を許可したか、Wi-Fi が「パブリック」になっていないかを確かめます。
- **開かない・おかしい**：メニューの「ログ」を開いて、その内容を添えて知らせてください。

---

<a id="english"></a>

## English

Court Flow runs an open taekwondo tournament from one PC at the venue: entries, categories, draws and brackets, the timetable, the day itself (results from each court, the waiting area, venue monitors, calling competitors aloud) and the printouts (winners, results, certificates). No account, no server to rent; it works on the venue's Wi-Fi without the internet. Made for unofficial and practice-minded tournaments. Windows only.

**Install.** Download `CourtFlow-Setup-<version>.exe` from the [latest release](https://github.com/daisuke4962/court-flow/releases/latest) and run it. The installer is not signed, so Windows SmartScreen warns the first time: choose "More info", then "Run anyway". On first start Windows asks whether the app may use the network: **allow it on private networks**, or the court devices cannot connect. If the venue Wi-Fi is marked as a public network, switch it to private in Windows settings.

**Before the day,** work down the menu on the left (entries may carry each competitor's nationality, a three-letter code, and region, used for placing referees) (how the timetable is made automatically: [docs/timetable.md](docs/timetable.md#english-summary)): tournament settings (where "Take times from an earlier tournament" uses how long bouts and performers really took last time, and where seconds are registered, "Keep seconds from clashing" with the number of seconds per club keeps a club's bouts from running on more courts at once than it has seconds; clashes left are listed on the timetable page), the checklist (what the app can see is ready, the medals needed, and your own list from getting ready to tidying up), entries, categories, draws, timetable, devices and screens (QR codes, role cards for each court and the waiting area, and who does what), print and export. Use "Tournament records" → "Practice tournament" to rehearse with the staff on a copy; the real record does not change.

**On the day,** set up the USB backup ("Tournament records"), hand out the role cards, record arrivals at reception (split over 2 to 10 desks by category or by club where it gets busy: shared out evenly, then moved by hand if needed; someone in both events goes to the desk of their first category; each desk's device lists its own competitors, a search finds everyone, and desk signs, desk QR codes and cards print, and the phone page shows each competitor's desk) (and weights, where the tournament weighs in: a weight outside its category goes to HQ, who moves the competitor or lets it stand; weigh-in is off unless turned on in the settings), hand awards out from the Awards page (each category that is over, with calling the winners, reading the places aloud, its certificates and a count of medals), and open the venue monitors from "Devices and screens" (they go full screen on a second display; F11 toggles). Competitors who have not arrived can be called aloud with 🔊 Call. Staff devices can call HQ ("📣 Call HQ": referee needed, a fault, an injury), which shows in red at HQ with a chime; HQ answers "On my way" and "Done", and posts notices to every staff device (and the venue screens and phones, if chosen) from "📢 Notices". Accidents and injuries are written down on the Accidents page (also from an injury call), printed or saved as CSV for a claim or report; they stay on the HQ computer. [Referee Flow](https://github.com/daisuke4962/referee-flow), the referee placement app, reads the bouts and their progress from Court Flow over the venue's network (`http://localhost:8790` on the same PC). [Poomsae Scoring](https://github.com/daisuke4962/poomsae-scoring) (0.5.0 or later) reads a court's poomsae categories ranked by score with a staff link of that court (Add device there, as each link is for one device) and sends each performer's score back; level scores are ordered by the place Poomsae Scoring decided (WT tie-breaks, re-performance). Scores are taken once the draw is locked, and not when results are set to HQ only. Afterwards, print the winners, results by club (a medal table and every competitor's place, club by club), all results and certificates.

**Printing** in the app makes a PDF and opens it in the PDF viewer, where it can be checked, printed or kept (menu: Printed PDFs). For certificates on pre-printed paper, print the test page with the scale first, and always print at **actual size (100%)**.

**Records** live in `%APPDATA%\Court Flow\data` (menu: Record folder). Every change is on disk before it is confirmed, so a restart carries on where it stopped, and updates never touch the records.

**Updates** are offered when the app starts with the internet available; nothing downloads unless you agree.

**Trouble:** "Port 8790 is already in use" means another copy is running. If devices cannot connect, check they are on the same Wi-Fi and that the firewall allows the app on private networks. Otherwise, open the log from the menu and send it along.

### Staff access

Give each device its own staff QR code. The first browser to open it registers automatically. Use the same browser and host address to reconnect. In Devices and screens, add another device for the same role or reissue a single code by its printed device number. Reprint old shared-key cards after upgrading. Each tournament and practice copy has separate codes. Switching records disconnects staff.

Courts can mark arrivals and enter or undo results for their assigned bouts, subject to the HQ-only setting. Waiting marks arrivals across courts. Reception handles check-ins and weights at its assigned desk (desk 1 on unsplit days). Awards records medal handovers. Each device can call HQ and close its own calls.

The URL fragment contains a single-browser invitation. The browser stores a random secret in local storage. The server stores invitations and credential digests in a separate `<record>.staff.json` file under the data directory. Tournament backups exclude these credentials. Issue new codes when restoring on a new PC. Keep unused codes private and use trusted venue Wi-Fi because local HTTP and WebSocket traffic is unencrypted.

## Running from source

Needs [Node.js](https://nodejs.org/) 22.18 or later (the tests run TypeScript directly).

```
npm install
npm run build
npm start            # the server alone, on http://localhost:8790/
npm run desktop      # the desktop app
npm run dist         # the installer, in apps/desktop/release/upload
npm test
```

## Licence

MIT (see `LICENSE`). The installer includes Cloudflare's `cloudflared` (Apache License 2.0) for the optional link from outside the venue; its licence is installed next to it.
