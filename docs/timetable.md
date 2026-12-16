# タイムスケジュールはどう作られるか

Court Flow の中心は、**どのカテゴリをどのコートで、どの順番に、何時ごろ行うか**を自動で組む仕組みです。この文書は、その考え方と中身、そして「なぜこの方法なのか」を、手法を比べた結果とあわせて説明します。

[English summary below](#english-summary)

---

## 1. 何を決める問題なのか

組み合わせ（誰と誰が戦うか）は抽選で決まっています。タイムスケジュールで決めるのは、決まった試合を**どのコートで、いつ始めるか**です。

難しいのは、試合どうしがつながっていることです。

- トーナメントの2回戦は、1回戦の勝者が決まるまで始められません。そのうえ勝った選手には**休憩**が要ります。
- **プムセとキョルギの両方に出る選手**がいます。その2つのカテゴリを同時に行うことはできず、着替えと防具を付ける時間も要ります。
- 1面のコートで同時に進めるカテゴリは**いくつまで**（初期値3）と決めています。いくつも並行すると、選手も審判も混乱するからです。
- 昼休み、プムセを先に全部終える／コートごとに先に行う／混ぜて並行、決勝をメインコートでまとめて行う、といった大会ごとの決まりもあります。

研究の分類でいうと、これは時間割づくりではありません。**時間差つきの先行関係がある資源制約スケジューリング（RCPSP/max）**の一種です（[Brucker et al. 1999](https://ideas.repec.org/a/eee/ejores/v112y1999i1p3-41.html)、[Hartmann & Briskorn 2010](https://www.hsba.de/fileadmin/user_upload/bereiche/_dokumente/6-forschung/profs-publikationen/Hartmann_2010_A_Survey_of_Variants_and_Extensions_of_the_Resource-Constraints_Project_Scheduling_Problem.pdf)）。スポーツの日程の研究は、大半がリーグ戦の対戦表づくりです（[Kendall et al. 2010](https://www.graham-kendall.com/papers/kkru2010.pdf)）。この問題は、それとは別のものです。

## 2. 「計画」と「時刻」を分ける

Court Flow は、時刻を直接決めません。決めるのは**各コートが受け持つカテゴリの並び**だけです。これを「計画」と呼びます。

```
コート1: 小学生男子 -30kg → 中学生女子 -45kg → ペア …
コート2: 小学生女子 -30kg → 一般男子 -68kg → …
```

時刻は、この計画をもとに**大会の一日を頭から順にたどって**求めます（リストスケジューリング、研究の言葉では並列のスケジュール生成）。

- どこかのコートが空いたら、そのコートが受け持つカテゴリの試合のうち、**いちばん早く始められるもの**を始めます。
- 「始められる」とは、前の試合が終わって休憩が明けていること、同じ選手が出る別のカテゴリが進行中でないこと、同時に進めるカテゴリの数を超えないこと、昼休みにかからないこと、をすべて満たしていることです。

同じ計画からは、いつでも同じ時刻が出ます。そのため大会の記録には計画だけを残せば足ります。また、当日の進行も同じ仕組みで動きます（7章）。

```mermaid
flowchart LR
  P[計画<br/>各コートのカテゴリの並び] --> S[一日をたどる<br/>空いたコートで<br/>始められる試合から]
  S --> T[時刻<br/>各試合の開始・終了]
  T --> F[点数<br/>一日が終わる時刻 など]
  F -->|より良い計画を探す| P
```

### 1試合・1演技の長さ

- **キョルギ**：ラウンド数 × ラウンド時間 × (1 + 中断の割合) + ラウンド間の休憩 + 入れ替え。30秒単位に切り上げます。初期値（2分×3ラウンド、中断30%、休憩1分、入れ替え1分30秒）なら1試合11分30秒です。
- **プムセ**：1人（1組）あたりの時間 × 人数。2本の演武・採点・入れ替えを含めた時間です。
- カテゴリごとに変えられます。

### 守る決まり

- トーナメントの試合は、その前の試合の勝者を待ち、さらに**休憩時間**をあけます。
- 総当たりでは、同じ選手の試合の間に休憩時間をあけます。
- **同じ選手を含む2つのカテゴリは、同時に行いません。** 間に種目間の時間（着替え）をあけます。2回戦以降に誰が勝ち上がるかは当日まで分かりません。そのためカテゴリ単位で重ねないようにしています。手法の比較（6章）では、試合単位で細かく見る方法と終わる時刻が平均で同じでした。安全で、説明もしやすい方を選んでいます。
- 1面で同時に進めるカテゴリは、決めた数まで。
- プムセとキョルギの順番（会場全体でプムセ先／コートごとにプムセ先／混ぜて並行）、コートの種目分け。
- 昼休みには試合をしません。長いプムセのカテゴリは、昼休みの間は止まり、昼休みの後に続きから行います。
- 決勝をメインコートでまとめるときは、決勝（と3位決定戦）をそのコートで、決めた時刻より後に行います。
- **タイムスケジュールを公開した後は、どのカテゴリも公開した時刻より早くは始めません**（「原則早めません」）。選手や家族は、公開された時刻をもとに動くからです。

## 3. 良い計画とは：点数

計画の良し悪しは、一つの数（点数、小さいほど良い）で比べます。

1. **一日が終わる時刻**。これがほぼすべてです。
2. カテゴリが間延びしていないか（カテゴリの最初の試合から最後の試合までの時間が、試合時間の合計よりどれだけ長いか）を少しだけ。同じ終了時刻なら、選手の待ちが少ない方を選びます。
   - **コートの使い方のかたより**も少しだけ。コートごとの「朝から最後の試合が終わるまでの時間」と「試合・演技の時間の合計」をそれぞれ2乗して足します（合計の方を3倍に数えます）。一日の終わりを決めないコート（キョルギが夕方まで続く日のプムセのコートなど）で効きます。これがないと、片方のプムセのコートが朝のうちに空き、もう片方とその審判団だけが一日中働く計画になることがありました。重みは小さく、一日の終わりを遅らせてまで揃えることはしません。
   - 合計の方を重く数えるのは、キョルギにも出る選手のいるプムセのカテゴリが、どのコートに置いても午後まで待つことがあるからです。終わる時刻だけで比べると、そのコートに他のカテゴリまで集めて、もう片方を空けてしまいます。
3. **公開した後**は、さらに次の2つを足します。
   - 公開した時刻より遅れた時間（1秒につき0.5）
   - 公開と違うコートへ移ったカテゴリの数（1つにつき10分ぶん）

   一日を数分縮めるために、多くの選手の予定を崩すことはしません。
4. **セコンドの重なりを避ける**設定のときは、セコンドが足りなくなる時間の見込みも足します（下の「セコンドの重なり」）。

### セコンドの重なり（設定したときだけ）

公式大会のようにセコンドを登録する大会では、所属ごとのセコンドの人数を入れます（初めは1人）。同じ所属の試合が、その人数より多くのコートで同時に進まないようにします。コートの移動に2分を見ます。

- **だれが出るかの見込み**：キョルギの1回戦（抽選の後）と総当たりは確かです。プムセは抽選の演技順から、一人ずつのおおよその時刻を出します。2回戦から先は、毎試合五分五分として勝ち上がる確率で見ます。抽選の前は、カテゴリのだれが当たってもおかしくないとして見ます。
- **点数**：コートごとに「その所属がいる確率」を出し、セコンドの人数を超える分の見込み時間を足し合わせます。そこへさらに「足りなくなる確率」を掛けるので、確かな重なりは強く、2人の番狂わせが要るような重なりはほとんど数えません。重みは1秒につき0.3です。試した例（4面・約10時間半の大会3つ）では、重なりの見込み時間が3〜4割減り（確かな重なりの時間は例によってほぼ0〜4割半）、一日の終わりは10〜20分ほど遅れました。重みを1にすると終わりが最大2時間半あまり遅れたため、軽くしています。
- **一日をたどる計算でも避けます**：コートが空いたとき、同じ時刻に始められる試合が複数あれば、他のコートに同じ所属がいない試合を先にします。終わる時刻は変わらず、これだけで重なりの見込み時間が1〜4割減りました。
- 避けきれなかった重なりは、タイムスケジュールの画面に「確実に重なる」と「勝ち上がり次第で重なるおそれ（20%以上）」に分けて出します。

## 4. まず素早く一つ作る（優先規則）

最初の計画は、次の3通りの並べ方で作ります。

- 試合時間の合計が大きいカテゴリから
- 1面だけで行ったときに時間のかかるカテゴリから（大きなトーナメントは決勝まで勝ち上がりを待つため、試合数のわりに長くかかります）
- カテゴリの一覧の順に

どの並べ方でも、カテゴリを一つずつ、その時点で受け持ちの少ないコートへ割り当てます。3通りの計画（公開済みならその計画も）を評価し、いちばん点数の良いものを出発点にします。一瞬で終わり、それなりの計画になります。

## 5. 磨く：焼きなまし法

出発点の計画を、**焼きなまし法**（simulated annealing）で少しずつ良くします。毎回、計画を少しだけ変えた案を作り、一日をたどって点数を出します。

| 変え方 | 割合 | 内容 |
|---|---|---|
| 移す | 40% | カテゴリを1つ、別のコートの好きな位置へ移す。半分は、いちばん遅く終わるコートから移す。行き先は半分、同じ種目を受け持てるコートのうちいちばん早く終わるコート |
| 入れ替える | 30% | 別のコートにある2つのカテゴリを入れ替える |
| 並べ替える | 30% | 1つのコートの中で、カテゴリの順番を変える |

点数が良くなる案は必ず採ります。**悪くなる案も、ある確率で採ります。** 最初は大胆に（数分悪くなる案もよく採る）、時間が経つにつれて慎重にします（温度を120秒から2秒へ下げる）。目先の改善だけでは抜け出せない行き止まりから出るためです。しばらく（1500回）良くならなければ、それまでの最良の計画からやり直します。

コートの使い方のかたよりは、探している途中では重く数えます（温度が高い最初は60倍、終わりに点数と同じ重さ）。キョルギのコートの並びが、空いたプムセのコートを前提に固まってしまうと、一つずつ変えるだけでは一日を遅らせずに戻せないからです。どの計画を最良とするかは、いつも3章の点数で決めます。

- 探す時間は画面で選べます（5秒・15秒・30秒）。そのままの計算で**1秒に1万4千〜1万9千通り**を評価できます。
- 計算は画面とは別の場所（Web Worker）で行うので、その間も画面は止まりません。
- 今の計画より良いものが見つかったときだけ置き換えます。見つからなければ今の計画のままです。大会当日に組み直すときは、すぐには置き換えず、今の計画と並べて**案**として見せ、主催者が採るかどうかを決めます。どの場合も、手でコートや順番を直せます。

## 6. なぜこの方法か：手法の比較

採用の前に、同じ例題・同じ時間で手法を比べました（[bench/](../bench/README.md)、[結果の数字](../bench/results/summary.md)）。

- **例題**：72問。小（平均181試合）・中（298試合）・大（422試合）を各24問。プムセだけ、キョルギだけ、両方（コートを種目で分ける／並行／コートごとにプムセ先／会場全体でプムセ先）の6つの大会形式です。
- **比べた手法**：
  - 優先規則だけ（4章）
  - 最初の試作の局所探索
  - **焼きなまし（採用）**
  - 直列のスケジュール生成
  - **CP-SAT**（Google OR-Tools の制約ソルバー。答え合わせ用）
- **物差し**：4つの**理論下限**（「どう組んでもこれより早くは終わらない」時刻）との差です。
  - コートの負荷：全試合時間 ÷ コート数
  - 勝ち上がりの連鎖：決勝までのラウンドの積み重ね
  - 選手：両種目に出る選手が出られる全試合
  - 箱詰め：カテゴリをコートに詰めたときの最小値

**下限との差（平均、分）**

| 手法 | 時間 | 小（181試合） | 中（298試合） | 大（422試合） |
|---|---|---|---|---|
| 優先規則だけ | 一瞬 | 7.6 | 18.3 | 33.0 |
| 最初の試作 | 30秒 | 4.7 | 9.7 | 10.1 |
| **焼きなまし** | 5秒 | **1.8** | **2.8** | **6.6** |
| **焼きなまし** | 30秒 | **1.5** | **2.1** | **3.5** |

- 焼きなましは30秒で、どの規模でも、ほかの手法を含めて見つかった最良の日程と平均で同じになりました。小・中なら5秒でも、すべての例題で最良から5分以内です。
- 400試合を超える大会でも、理論上これ以上縮まらない時刻から**平均3〜4分**の日程が30秒で出ます。
- CP-SAT は、1問60秒・8スレッドでも72問中25問で日程を出せませんでした。焼きなましより短い日程を見つけたのは1問だけで、その差は30秒です。そのため製品には入れず、焼きなましの日程が**最適だと証明する役**に使いました（24問で最適と証明）。
- すべての手法・すべての例題で、日程を独立に検査しました。検査したのは、コートの重複、休憩、両種目の選手、1面で同時に進めるカテゴリの数です。違反は0でした。

## 7. 当日：遅れたら

予定どおりには進みません。結果が入るたびに、同じ「一日をたどる」計算をやり直します。

- 結果の入った試合は、**実際に終わった時刻**で固定します。始まったカテゴリは、そのコートのまま進めます。
- 残りの試合は、**今より前には**置きません。
- **ペース**：同じコートで続いた試合の間隔を、予定と実際で比べます。その比の中央値で、残りの試合の長さを伸び縮みさせます。キョルギとプムセは別々に見ます。4つ以上の実績がたまってから使い、0.7倍〜1.5倍の範囲に収めます。
- 遅れが大きいときは「タイムスケジュール」で組み直しの案を探せます。このときは3章の点数に「公開した時刻より遅れた時間」と「移したカテゴリの数」が入ります。そのため、**公開した予定をなるべく崩さない案**が出ます。公開時刻より早めることはしません。

## 8. 時刻は「幅」で示す

「11時20分開始」と1つの時刻で示すと、それより早く始まることも遅れることもあります。Court Flow は、目安の時刻に**幅**を添えます。

- 同じ計画で、一日を**100回**たどり直します。そのたびに、各試合の長さを偶然で伸び縮みさせます。
  - 1試合ごとのばらつき：だいたい ±30%
  - その日全体のばらつき（出だしが遅い、長い手当てが入る、など）：だいたい ±8%
- 試合ごと・コートごと・一日の終わりについて、**100回のうち10回目に早い時刻〜90回目の時刻**を幅として示します。

このやり方には理由があります。トーナメントの後半は、前の試合のうち**いちばん遅く終わるもの**を待ちます。そのため、平均の時間だけで計算すると、開始を早めに見積もってしまいます（[MacCrimmon & Ryavec 1964](https://ideas.repec.org/a/inm/oropre/v12y1964i1p16-37.html) が指摘した偏りです）。偶然を入れて何度もたどると、この偏りが表に出ます。当日に計画を立て直しながら進める考え方は、予測と反応を組み合わせたスケジューリングに当たります（[Herroelen & Leus 2005](https://econpapers.repec.org/RePEc:eee:ejores:v:165:y:2005:i:2:p:289-306)）。

## 9. コードの場所

| 中身 | ファイル |
|---|---|
| モデル、一日をたどる計算、点数、優先規則、焼きなまし | [packages/shared/src/schedule.ts](../packages/shared/src/schedule.ts) |
| 時刻の幅（100回のたどり直し） | [packages/shared/src/forecast.ts](../packages/shared/src/forecast.ts) |
| セコンドの重なり（確率と点数） | [packages/shared/src/seconds.ts](../packages/shared/src/seconds.ts) |
| 画面の裏で探す処理 | [apps/web/src/planner.worker.ts](../apps/web/src/planner.worker.ts) |
| 手法の比較 | [bench/](../bench/README.md) |

---

<a id="english-summary"></a>

## English summary

**The problem.** The draw decides who meets whom; the timetable decides which court each category runs on and when. Bouts depend on each other (a second-round bout waits for the first-round winners plus their rest), some competitors enter both poomsae and kyorugi, a court runs at most a set number of categories at once, and each tournament has its own rules (lunch, poomsae first, finals together on a main court). This is a resource-constrained project scheduling problem with time lags (RCPSP/max), not a league timetabling problem.

**Plans and times are separate.** A plan is only each court's list of categories. The times come from running the day forward (a list scheduler): whenever a court is free, it starts the bout that can begin soonest without breaking a rule. The same plan always gives the same times, so the record keeps only the plan, and the day itself runs on the same code. Two categories that share a competitor never overlap (with changing time between); in the benchmark this coarse, safe rule ended the day no later on average than tracking competitors bout by bout. Once a timetable is published, no category starts before its published time.

**Scoring.** The end of the day, plus a little for categories left stretched out, and a little for courts used unevenly: for each court, the square of its time from the start of the day to its last bout plus three times the square of its bouts' time, summed. This matters for courts that do not decide the end of the day (poomsae courts while kyorugi runs into the evening); without it one poomsae court could stand idle from the morning while the other, and its referee team, worked all day. The work counts more because a poomsae category that shares competitors with kyorugi may have to wait until the afternoon wherever it goes, and finishing times alone would then empty the other court. After publication, also 0.5 per second a category runs later than published and 10 minutes per category moved to another court, so a search never breaks many people's plans to save a few minutes.

**Seconds (optional).** Where seconds are registered, each club has a number of them (one unless set), and its bouts on other courts at once should not need more (with 2 minutes to move between courts). Round one after the draw, round robins and the poomsae performance order are sure; later rounds count by the chance of getting there, every bout an even match. The score adds the expected time a club is short of seconds, times the chance it is short at all, at 0.3 per second: in tests (three tournaments, 4 courts, about 10.5 hours) the expected clash time fell by 30–40% (sure clashes by roughly 0–45%, depending on the case) and the day ended 10–20 minutes later (a weight of 1 cost up to 2.5 hours). The list scheduler also breaks ties between bouts that can start at the same moment in favour of the one whose clubs are not busy elsewhere, which alone cut the expected clash time by 10–40% at no cost. Clashes left are listed on the timetable page, sure ones apart from those that depend on who wins.

**Search.** A quick plan comes from three priority rules (largest work first, longest alone-on-a-court first, list order), each category going to the least-loaded court. Simulated annealing then improves it, for 5, 15 or 30 seconds in a Web Worker. It moves a category to another court (40%; half the time from the court that ends last, and half the time to the eligible court that ends first), swaps two (30%), or reorders a court (30%). The temperature falls from 120 to 2 seconds, and the search restarts from the best after 1,500 moves without improving. While searching, uneven courts count more (60 times while the temperature is high, falling to the score's own weight at the end): once the kyorugi courts are fitted around an idle poomsae court, no single change undoes it without a later day. The best plan is always judged by the score alone. Plain re-evaluation reaches 14,000–19,000 plans per second. A better plan replaces the current one (a worse one does not); on the day it is shown as a proposal beside the current plan, for the organiser to take or leave. Courts and order can always be changed by hand.

**Why this method.** We compared methods on 72 generated tournaments (averages of 181, 298 and 422 bouts; six tournament formats). The measure was the gap to the strongest of four lower bounds: court load, the chain of rounds, competitors, and bin packing.

- Annealing for 30 seconds came within **1.5, 2.1 and 3.5 minutes** of the bound on average, matching the best schedule any method found.
- Priority rules alone were 7.6 to 33 minutes off.
- Google OR-Tools CP-SAT, given 60 seconds and 8 threads, found no schedule for 25 of the 72 and beat annealing only once, by 30 seconds. It is not in the product; it served to prove 24 of the annealed schedules optimal.
- An independent check found no broken rule in any schedule.

**On the day.** Fought bouts are fixed at the time they ended. A category that has started stays on its court, and nothing left starts before now. The rest is scaled by the pace seen so far: the median ratio of actual to planned gaps between results on a court, per event, used after 4 samples and kept within 0.7–1.5. Re-planning keeps the published timetable as far as it can.

**Times as ranges.** The day is re-run 100 times with bout lengths varied at random: about ±30% per bout and ±8% for the whole day. Each time is shown with the range from the 10th to the 90th run. Later rounds wait for the slowest of their feeding bouts, so times computed from averages come out too early (the merge-event bias); random re-runs bring it into view.
