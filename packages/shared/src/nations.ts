// Nationalities as three-letter codes (IOC style, as WT uses), read from what people write in entry
// sheets. The same table as Referee Flow's, so both apps write a country the same way.

// Codes as WT and the IOC write them, with the names and two-letter codes people put in sheets.
// Any other three capital letters are taken as they are.
const NATIONS = `
JPN|日本|Japan|JP KOR|韓国,大韓民国|Korea,South Korea,Republic of Korea|KR PRK|北朝鮮|North Korea,DPR Korea|KP
CHN|中国,中華人民共和国|China|CN TPE|台湾,チャイニーズタイペイ|Chinese Taipei,Taiwan|TW HKG|香港|Hong Kong|HK
MAC|マカオ|Macau,Macao|MO MGL|モンゴル|Mongolia|MN PHI|フィリピン|Philippines|PH THA|タイ|Thailand|TH
VIE|ベトナム|Vietnam,Viet Nam|VN MAS|マレーシア|Malaysia|MY SGP|シンガポール|Singapore|SG INA|インドネシア|Indonesia|ID
IND|インド|India|IN NEP|ネパール|Nepal|NP PAK|パキスタン|Pakistan|PK BAN|バングラデシュ|Bangladesh|BD
SRI|スリランカ|Sri Lanka|LK KAZ|カザフスタン|Kazakhstan|KZ UZB|ウズベキスタン|Uzbekistan|UZ KGZ|キルギス|Kyrgyzstan|KG
TJK|タジキスタン|Tajikistan|TJ IRI|イラン|Iran|IR IRQ|イラク|Iraq|IQ JOR|ヨルダン|Jordan|JO
KSA|サウジアラビア|Saudi Arabia|SA UAE|アラブ首長国連邦|United Arab Emirates|AE AFG|アフガニスタン|Afghanistan|AF
LBN|レバノン|Lebanon|LB AUS|オーストラリア|Australia|AU NZL|ニュージーランド|New Zealand|NZ
USA|アメリカ,アメリカ合衆国,米国|United States,USA,America|US CAN|カナダ|Canada|CA MEX|メキシコ|Mexico|MX
BRA|ブラジル|Brazil|BR ARG|アルゼンチン|Argentina|AR CHI|チリ|Chile|CL COL|コロンビア|Colombia|CO
PER|ペルー|Peru|PE VEN|ベネズエラ|Venezuela|VE DOM|ドミニカ共和国|Dominican Republic|DO CUB|キューバ|Cuba|CU
PUR|プエルトリコ|Puerto Rico|PR GBR|イギリス,英国|Great Britain,United Kingdom,UK|GB FRA|フランス|France|FR
GER|ドイツ|Germany|DE ITA|イタリア|Italy|IT ESP|スペイン|Spain|ES POR|ポルトガル|Portugal|PT
NED|オランダ|Netherlands|NL BEL|ベルギー|Belgium|BE SUI|スイス|Switzerland|CH AUT|オーストリア|Austria|AT
DEN|デンマーク|Denmark|DK SWE|スウェーデン|Sweden|SE NOR|ノルウェー|Norway|NO FIN|フィンランド|Finland|FI
IRL|アイルランド|Ireland|IE POL|ポーランド|Poland|PL CZE|チェコ|Czechia,Czech Republic|CZ SVK|スロバキア|Slovakia|SK
HUN|ハンガリー|Hungary|HU CRO|クロアチア|Croatia|HR SRB|セルビア|Serbia|RS SLO|スロベニア|Slovenia|SI
BIH|ボスニア・ヘルツェゴビナ|Bosnia and Herzegovina|BA MKD|北マケドニア|North Macedonia|MK GRE|ギリシャ|Greece|GR
BUL|ブルガリア|Bulgaria|BG ROU|ルーマニア|Romania|RO MDA|モルドバ|Moldova|MD TUR|トルコ|Turkey,Turkiye|TR
UKR|ウクライナ|Ukraine|UA RUS|ロシア|Russia|RU BLR|ベラルーシ|Belarus|BY AZE|アゼルバイジャン|Azerbaijan|AZ
GEO|ジョージア|Georgia|GE ARM|アルメニア|Armenia|AM ISR|イスラエル|Israel|IL CYP|キプロス|Cyprus|CY
LAT|ラトビア|Latvia|LV LTU|リトアニア|Lithuania|LT EST|エストニア|Estonia|EE EGY|エジプト|Egypt|EG
MAR|モロッコ|Morocco|MA TUN|チュニジア|Tunisia|TN ALG|アルジェリア|Algeria|DZ NGR|ナイジェリア|Nigeria|NG
NIG|ニジェール|Niger|NE CIV|コートジボワール|Cote d'Ivoire,Ivory Coast|CI SEN|セネガル|Senegal|SN
RSA|南アフリカ|South Africa|ZA KEN|ケニア|Kenya|KE GAB|ガボン|Gabon|GA
`;

const ISO3 = `
DEU:GER NLD:NED CHE:SUI PRT:POR DNK:DEN HRV:CRO SVN:SLO GRC:GRE BGR:BUL IRN:IRI SAU:KSA ARE:UAE PHL:PHI
VNM:VIE MYS:MAS IDN:INA TWN:TPE MNG:MGL ZAF:RSA NGA:NGR NER:NIG LVA:LAT CHL:CHI PRI:PUR NPL:NEP LKA:SRI
BGD:BAN KWT:KUW OMN:OMA
`;

const normNat = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s　・.'’()-]/g, '');

const NAT_LOOKUP: Map<string, string> = (() => {
  const m = new Map<string, string>();
  for (const item of NATIONS.trim().split(/\s(?=[A-Z]{3}\|)/)) {
    const [code, ja, en, iso] = item.trim().split('|');
    for (const name of [...ja.split(','), ...en.split(','), iso]) m.set(normNat(name), code);
  }
  // ISO three-letter codes that differ from the sports codes.
  for (const pair of ISO3.trim().split(/\s+/)) { const [iso, code] = pair.split(':'); m.set(normNat(iso), code); }
  return m;
})();

/** The Japanese name for a code, when known (for the list on screen). */
export const NAT_NAMES_JA: Record<string, string> = Object.fromEntries(
  NATIONS.trim().split(/\s(?=[A-Z]{3}\|)/).map(item => { const [code, ja] = item.trim().split('|'); return [code, ja.split(',')[0]]; }),
);

/**
 * A nationality as written in a sheet, as a code: "JPN", "jpn", "JP", "日本", "Japan" all give "JPN".
 * '' for an empty cell; null when it cannot be read.
 */
export function readNat(raw: string): string | null {
  const s = raw.normalize('NFKC').trim();
  if (!s) return '';
  const hit = NAT_LOOKUP.get(normNat(s));
  if (hit) return hit;
  if (/^[A-Za-z]{3}$/.test(s)) return s.toUpperCase();
  return null;
}
