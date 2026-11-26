// ISO 3166-1 alpha-2 codes. MENA first (brief 5.1), then the rest of the world.
// Names are rendered per language at build time with Intl.DisplayNames.
export const MENA_COUNTRIES = ["SA","AE","KW","QA","BH","OM","EG","MA","JO","IQ","DZ","TN","LB","LY","PS","YE","SY","SD","MR"] as const;

export const OTHER_COUNTRIES = ["AD","AF","AG","AI","AL","AM","AO","AQ","AR","AS","AT","AU","AW","AX","AZ","BA","BB","BD","BE","BF","BG","BI","BJ","BL","BM","BN","BO","BQ","BR","BS","BT","BV","BW","BY","BZ","CA","CC","CD","CF","CG","CH","CI","CK","CL","CM","CN","CO","CR","CU","CV","CW","CX","CY","CZ","DE","DJ","DK","DM","DO","EC","EE","EH","ER","ES","ET","FI","FJ","FK","FM","FO","FR","GA","GB","GD","GE","GF","GG","GH","GI","GL","GM","GN","GP","GQ","GR","GS","GT","GU","GW","GY","HK","HM","HN","HR","HT","HU","ID","IE","IL","IM","IN","IO","IR","IS","IT","JE","JM","JP","KE","KG","KH","KI","KM","KN","KP","KR","KY","KZ","LA","LC","LI","LK","LR","LS","LT","LU","LV","MC","MD","ME","MF","MG","MH","MK","ML","MM","MN","MO","MP","MQ","MS","MT","MU","MV","MW","MX","MY","MZ","NA","NC","NE","NF","NG","NI","NL","NO","NP","NR","NU","NZ","PA","PE","PF","PG","PH","PK","PL","PM","PN","PR","PT","PW","PY","RE","RO","RS","RU","RW","SB","SC","SE","SG","SH","SI","SJ","SK","SL","SM","SN","SO","SR","SS","ST","SV","SX","SZ","TC","TD","TF","TG","TH","TJ","TK","TL","TM","TO","TR","TT","TV","TW","TZ","UA","UG","UM","US","UY","UZ","VA","VC","VE","VG","VI","VN","VU","WF","WS","YT","ZA","ZM","ZW"] as const;

export const ALL_COUNTRY_CODES: readonly string[] = [...MENA_COUNTRIES, ...OTHER_COUNTRIES];

export function countryOptions(lang: "ar" | "en") {
  const dn = new Intl.DisplayNames([lang], { type: "region" });
  const collator = new Intl.Collator(lang);
  const name = (code: string) => dn.of(code) ?? code;
  const mena = MENA_COUNTRIES.map((code) => ({ code, name: name(code) }));
  const rest = OTHER_COUNTRIES.map((code) => ({ code, name: name(code) })).sort((a, b) =>
    collator.compare(a.name, b.name),
  );
  return { mena, rest };
}
