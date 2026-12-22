import { useRef, useState, type ReactNode } from 'react'
import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/max'

// ISO alpha-3 display codes, with local abbreviations for AC, TA and XK.
const shortCodes: Record<string,string> = {
  AC: 'ASC', AD: 'AND', AE: 'ARE', AF: 'AFG', AG: 'ATG', AI: 'AIA', AL: 'ALB', AM: 'ARM', AO: 'AGO', AR: 'ARG', AS: 'ASM', AT: 'AUT', AU: 'AUS', AW: 'ABW', AX: 'ALA', AZ: 'AZE',
  BA: 'BIH', BB: 'BRB', BD: 'BGD', BE: 'BEL', BF: 'BFA', BG: 'BGR', BH: 'BHR', BI: 'BDI', BJ: 'BEN', BL: 'BLM', BM: 'BMU', BN: 'BRN', BO: 'BOL', BQ: 'BES', BR: 'BRA', BS: 'BHS',
  BT: 'BTN', BW: 'BWA', BY: 'BLR', BZ: 'BLZ', CA: 'CAN', CC: 'CCK', CD: 'COD', CF: 'CAF', CG: 'COG', CH: 'CHE', CI: 'CIV', CK: 'COK', CL: 'CHL', CM: 'CMR', CN: 'CHN', CO: 'COL',
  CR: 'CRI', CU: 'CUB', CV: 'CPV', CW: 'CUW', CX: 'CXR', CY: 'CYP', CZ: 'CZE', DE: 'DEU', DJ: 'DJI', DK: 'DNK', DM: 'DMA', DO: 'DOM', DZ: 'DZA', EC: 'ECU', EE: 'EST', EG: 'EGY',
  EH: 'ESH', ER: 'ERI', ES: 'ESP', ET: 'ETH', FI: 'FIN', FJ: 'FJI', FK: 'FLK', FM: 'FSM', FO: 'FRO', FR: 'FRA', GA: 'GAB', GB: 'GBR', GD: 'GRD', GE: 'GEO', GF: 'GUF', GG: 'GGY',
  GH: 'GHA', GI: 'GIB', GL: 'GRL', GM: 'GMB', GN: 'GIN', GP: 'GLP', GQ: 'GNQ', GR: 'GRC', GT: 'GTM', GU: 'GUM', GW: 'GNB', GY: 'GUY', HK: 'HKG', HN: 'HND', HR: 'HRV', HT: 'HTI',
  HU: 'HUN', ID: 'IDN', IE: 'IRL', IL: 'ISR', IM: 'IMN', IN: 'IND', IO: 'IOT', IQ: 'IRQ', IR: 'IRN', IS: 'ISL', IT: 'ITA', JE: 'JEY', JM: 'JAM', JO: 'JOR', JP: 'JPN', KE: 'KEN',
  KG: 'KGZ', KH: 'KHM', KI: 'KIR', KM: 'COM', KN: 'KNA', KP: 'PRK', KR: 'KOR', KW: 'KWT', KY: 'CYM', KZ: 'KAZ', LA: 'LAO', LB: 'LBN', LC: 'LCA', LI: 'LIE', LK: 'LKA', LR: 'LBR',
  LS: 'LSO', LT: 'LTU', LU: 'LUX', LV: 'LVA', LY: 'LBY', MA: 'MAR', MC: 'MCO', MD: 'MDA', ME: 'MNE', MF: 'MAF', MG: 'MDG', MH: 'MHL', MK: 'MKD', ML: 'MLI', MM: 'MMR', MN: 'MNG',
  MO: 'MAC', MP: 'MNP', MQ: 'MTQ', MR: 'MRT', MS: 'MSR', MT: 'MLT', MU: 'MUS', MV: 'MDV', MW: 'MWI', MX: 'MEX', MY: 'MYS', MZ: 'MOZ', NA: 'NAM', NC: 'NCL', NE: 'NER', NF: 'NFK',
  NG: 'NGA', NI: 'NIC', NL: 'NLD', NO: 'NOR', NP: 'NPL', NR: 'NRU', NU: 'NIU', NZ: 'NZL', OM: 'OMN', PA: 'PAN', PE: 'PER', PF: 'PYF', PG: 'PNG', PH: 'PHL', PK: 'PAK', PL: 'POL',
  PM: 'SPM', PR: 'PRI', PS: 'PSE', PT: 'PRT', PW: 'PLW', PY: 'PRY', QA: 'QAT', RE: 'REU', RO: 'ROU', RS: 'SRB', RU: 'RUS', RW: 'RWA', SA: 'SAU', SB: 'SLB', SC: 'SYC', SD: 'SDN',
  SE: 'SWE', SG: 'SGP', SH: 'SHN', SI: 'SVN', SJ: 'SJM', SK: 'SVK', SL: 'SLE', SM: 'SMR', SN: 'SEN', SO: 'SOM', SR: 'SUR', SS: 'SSD', ST: 'STP', SV: 'SLV', SX: 'SXM', SY: 'SYR',
  SZ: 'SWZ', TA: 'TAA', TC: 'TCA', TD: 'TCD', TG: 'TGO', TH: 'THA', TJ: 'TJK', TK: 'TKL', TL: 'TLS', TM: 'TKM', TN: 'TUN', TO: 'TON', TR: 'TUR', TT: 'TTO', TV: 'TUV', TW: 'TWN',
  TZ: 'TZA', UA: 'UKR', UG: 'UGA', US: 'USA', UY: 'URY', UZ: 'UZB', VA: 'VAT', VC: 'VCT', VE: 'VEN', VG: 'VGB', VI: 'VIR', VN: 'VNM', VU: 'VUT', WF: 'WLF', WS: 'WSM', XK: 'XKX',
  YE: 'YEM', YT: 'MYT', ZA: 'ZAF', ZM: 'ZMB', ZW: 'ZWE',
}
const names = new Intl.DisplayNames(['en'], { type: 'region' })
const countries = getCountries().map(code => ({
  code, name: names.of(code) ?? code,
  short: shortCodes[code],
  dial: '+' + getCountryCallingCode(code)
})).sort((a,b) => a.name.localeCompare(b.name))

export function international(value:string, country:CountryCode) {
  const phone = parsePhoneNumberFromString(value, { defaultCountry:country, extract:false })
  return phone?.isValid() && phone.country === country && !phone.ext ? phone.number : ''
}

export default function CountryPhone({country,change,children}:{children:ReactNode;country:CountryCode; change:(c:CountryCode)=>void}) {
  const [open,setOpen]=useState(false)
  const [search,setSearch]=useState('')
  const current=countries.find(c=>c.code===country)!
  const matches=countries.filter(c=>(c.short+' '+c.name+' '+c.code+' '+c.dial).toLowerCase().includes(search.trim().toLowerCase()))

  const button=useRef<HTMLButtonElement>(null)
  function close() { setOpen(false); setSearch('') }
  return <div onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget)) close()}}>
    <div className="cx-in cx-phone-row">
      <button ref={button} type="button" aria-label={'Country code '+current.short+' '+current.dial}
        aria-expanded={open} onClick={()=>open?close():setOpen(true)}>
        {current.short} {current.dial} <span aria-hidden="true">▾</span>
      </button>
      {children}
    </div>
    {open && <div className="mt-2 rounded-xl border bg-white p-2" onKeyDown={e=>{
      if(e.key==='Escape'){close();button.current?.focus()}
      if(e.key==='Enter' && e.target instanceof HTMLInputElement) e.preventDefault()
    }}>
      <input autoFocus className="cx-in" type="search" aria-label="Search countries" placeholder="Country or calling code" value={search} onChange={e=>setSearch(e.target.value)}/>
      <div className="max-h-48 overflow-auto">{matches.map(c=><button key={c.code} type="button" className="block w-full text-left p-3 hover:bg-blue-50"
        onMouseDown={e=>e.preventDefault()} onClick={()=>{change(c.code);close();document.getElementById('cx-mobile')?.focus()}}>
        {c.short} {c.dial}
      </button>)}
      {!matches.length && <p>No matching country</p>}</div>
    </div>}
  </div>
}
