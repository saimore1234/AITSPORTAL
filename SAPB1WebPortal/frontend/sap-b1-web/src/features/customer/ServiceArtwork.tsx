/** Decorative illustration, independent of account and equipment status. */
export default function ServiceArtwork() {
  return <svg className="cx-art" viewBox="0 0 320 200" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="cx-machine" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#e4f2ff"/><stop offset="1" stopColor="#77a7d3"/></linearGradient>
      <linearGradient id="cx-motor" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#a8cde9"/><stop offset="1" stopColor="#477cae"/></linearGradient>
    </defs>
    <g fill="none" stroke="#b7d7f4" opacity=".26">
      <circle cx="164" cy="99" r="89"/><circle cx="164" cy="99" r="68"/><circle cx="164" cy="99" r="48"/>
      <path d="M18 99h286M164 7v181M35 160l250-121M45 33l238 130" strokeDasharray="3 6"/>
    </g>
    <ellipse cx="167" cy="174" rx="116" ry="13" fill="#081c37" opacity=".35"/>
    <g stroke="#d7e9fa" strokeWidth="1.5" strokeLinejoin="round">
      <path d="M58 153l149-19 54 19-151 25z" fill="#52799f"/>
      <path d="M58 153v10l52 24v-9z" fill="#315b84"/><path d="M110 178l151-25v10l-151 24z" fill="#406b93"/>
      <path d="M92 141l20-4 8 17-23 4zM180 128l19-4 12 17-23 5z" fill="#7398b7"/>
      <path d="M91 87l76-14 44 20-77 17z" fill="#bcdaf0"/>
      <path d="M91 87l43 23v36l-43-22z" fill="#6695bc"/>
      <path d="M134 110l77-17v36l-77 17z" fill="url(#cx-motor)"/>
      <path d="M96 91v30m8-26v30m8-26v30m8-26v30" stroke="#365f88"/>
      <path d="M142 110l58-13m-58 20l58-13m-58 20l58-13m-58 20l58-13" stroke="#4778a3"/>
      <ellipse cx="211" cy="111" rx="15" ry="20" fill="#8db7d8"/>
      <ellipse cx="213" cy="111" rx="9" ry="13" fill="#406c95"/>
      <path d="M215 105l26-5v13l-26 7z" fill="url(#cx-machine)"/>
      <path d="M117 79l29-6 16 8-29 7z" fill="#e1bc74" stroke="#f7d99a"/>
      <path d="M117 79v12l16 9V88z" fill="#a57835" stroke="#e6c582"/>
      <path d="M133 88l29-7v12l-29 7z" fill="#c79543" stroke="#f1d29a"/>
    </g>
    <g fill="#f4d28d"><circle cx="57" cy="64" r="3"/><circle cx="264" cy="54" r="3"/><circle cx="277" cy="127" r="2"/></g>
  </svg>;
}
