# Court Flow 手法比較（ベンチマーク）

タイムスケジュールとコート割のアルゴリズムを、同じ例題・同じ時間予算で比べたもの。
研究報告「テコンドー大会 日程 コート割 アルゴリズム研究」の「次のベンチマーク」をそのまま実行した。

## 結論（2026-12-02）

- **採用は A2（焼きなまし）**。下限との差は平均で S 1.5分・M 2.1分・L 3.5分（30秒）。5秒でも S・M はすべて最良から5分以内、L は 79%。
- **CP-SAT は製品に入れない**。60秒では 72問中 25問で日程を出せず、Node より短くできたのは1問・30秒だけ。A2 の日程が最適と証明できたのは 24問。
- **増分評価は不要**。そのままの計算で毎秒 1.4万〜1.9万回評価できる（試作の数百倍）。
- **両種目の選手は「階級単位で重ねない」でよい**。試合単位の扱いと終了時刻は平均で同じ（差 0.0分）、待ちはやや短い。制約なしとの差は平均 1.4分。
- 試作の方式（A1）は 30秒あっても A2 に届かない。直列 SGS（A3）は大きく劣るので使わない。A0（優先規則）は一瞬で出るので、当日の配車と初期案に使う。
- 4つの検査（コートの重複、休憩、両種目の選手、1面3階級まで）で違反は全手法・全例題で 0。CP-SAT の日程も同じ検査に通った。

数字の詳細は [results/summary.md](results/summary.md)。

## 中身

| ファイル | 役割 |
|---|---|
| lib/generate.mjs | 例題の生成器（S・M・L、6つの大会形式、乱数の種で再現） |
| lib/model.mjs | 共通の配列化と、両種目の選手の扱い（division / task / none） |
| lib/parallel.mjs | リストスケジューラ（並列 SGS）。A0・A1・A2 と当日の配車で使う |
| lib/serial.mjs | 直列 SGS（A3） |
| lib/methods.mjs | A0〜A3 |
| lib/bounds.mjs | 4つの下限（コート負荷・連鎖・選手・箱詰め） |
| lib/verify.mjs | 独立した検査 |
| cpsat/solve.py | A4（CP-SAT、オフラインの答え合わせ） |

## 実行

```powershell
node smoke.mjs 500 division
node run.mjs 24 16 1000,5000,30000
node summarize.mjs
```

CP-SAT は `cpsat/.venv` に OR-Tools 9.15 を入れて実行する（`python cpsat/solve.py results/instances results/results.jsonl results/cpsat.jsonl 60 8`）。
OR-Tools 9.15 は `repair_hint` を有効にすると一部の例題で異常終了したので、既定では切ってある。
