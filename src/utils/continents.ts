import { regionToISO } from './region'

export interface Continent {
  zh: string
  en: string
}

const OTHER: Continent = { zh: '其他', en: 'OTHER' }

const MEMBERS: [Continent, string][] = [
  [
    { zh: '亚洲', en: 'ASIA' },
    'CN HK MO TW JP KR KP MN SG MY TH VN ID PH KH LA MM BN TL IN PK BD LK NP BT MV KZ UZ KG TJ TM AF IR IQ SA AE QA KW BH OM YE JO LB SY IL PS TR GE AM AZ CY',
  ],
  [
    { zh: '欧洲', en: 'EUROPE' },
    'DE FR GB UK IE NL BE LU IT ES PT CH AT PL CZ SK HU RO BG GR HR SI RS BA ME MK AL XK MD UA BY RU FI SE NO DK IS EE LV LT MT AD MC LI SM VA GI GG JE IM FO EU',
  ],
  [
    { zh: '北美', en: 'N.AMERICA' },
    'US CA MX GL GT BZ SV HN NI CR PA CU JM HT DO PR BS BB TT CW KY BM',
  ],
  [{ zh: '南美', en: 'S.AMERICA' }, 'BR AR CL CO PE VE EC BO PY UY GY SR'],
  [{ zh: '大洋洲', en: 'OCEANIA' }, 'AU NZ FJ PG GU NC PF'],
  [
    { zh: '非洲', en: 'AFRICA' },
    'ZA EG NG KE MA DZ TN LY GH ET TZ UG SN CI CM AO ZM ZW MU RE SC RW SD',
  ],
]

const BY_ISO = new Map(
  MEMBERS.flatMap(([continent, codes]) => codes.split(' ').map((iso) => [iso, continent] as const)),
)

/** Continent of a node's region, which Komari stores as an emoji flag. */
export function regionToContinent(region?: string): Continent {
  return BY_ISO.get(regionToISO(region) ?? '') ?? OTHER
}
