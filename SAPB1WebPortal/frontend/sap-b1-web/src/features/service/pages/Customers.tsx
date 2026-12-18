import { countries } from './Geography';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MapPin, Plus, Search, MessageCircle } from 'lucide-react';
import type { Run, Summary } from './FieldService';
import { apiClient } from '../../../api/client';
import { AttachmentGallery } from '../kit/Attachments';

export type Customer={id:number;name:string;category:string;version:number;billingAddress:string;gstin:string;pan:string;terms:string;active:boolean;customerCode?:string|null;sapCardCode?:string|null;customerGroup?:string|null;primaryContact?:string|null;mobile?:string|null;whatsApp?:string|null;altMobile?:string|null;email?:string|null;shippingAddress?:string|null;whatsAppConsent?:boolean;whatsAppConsentAt?:string|null;portalAccess?:boolean;branchCode?:string|null;logoAttachmentId?:number|null};
export type Site={city:string;country:string;region:string;postalCode:string;customerId:number;site:string;code:string;address:string;contact:string;phone:string;whatsApp:string;email:string;district?:string|null;latitude?:number|string|null;longitude?:number|string|null;mapUrl?:string|null;regionId?:number|null};
const code=(c:{id:number;customerCode?:string|null})=>c.customerCode??'CUS-'+String(c.id).padStart(5,'0');
const blank:Site={city:'',country:'India',region:'',postalCode:'',customerId:0,site:'',code:'',address:'',contact:'',phone:'',whatsApp:'',email:''};
const fields={site:'Location',code:'Site code',address:'Service address',contact:'Contact person',phone:'Mobile / SMS',whatsApp:'WhatsApp for OTP',email:'Email',country:'Country',region:'State / region',city:'City',postalCode:'Postal code',district:'District',latitude:'Latitude',longitude:'Longitude',mapUrl:'Google Maps link'};
const base={name:'Customer name',customerGroup:'Customer group',primaryContact:'Primary contact person',mobile:'Mobile number',whatsApp:'WhatsApp number',altMobile:'Alternate mobile',email:'Email',billingAddress:'Billing address',shippingAddress:'Shipping address',gstin:'GSTIN',pan:'PAN',terms:'Payment terms',sapCardCode:'SAP customer code (optional link)'};
const optionalSite=['email','city','region','country','postalCode','district','latitude','longitude','mapUrl'];
const numberOrNull=(v:unknown)=>v===''||v==null?null:Number(v);

function RegionHint({site}:{site:Site}){
  const [text,setText]=useState('');
  useEffect(()=>{
    if(!site.country){setText('');return;}
    const t=setTimeout(()=>{
      apiClient.get('/service/regions/resolve',{params:{country:site.country,state:site.region||undefined,district:site.district||undefined,city:site.city||undefined,postalCode:site.postalCode||undefined}})
        .then(r=>{const d=r.data.data as {id:number|null;name:string|null;adminUser:string|null};
          setText(d.id?`Service region: ${d.name}${d.adminUser?' · administrator '+d.adminUser:''}`:'No service region covers this place yet. Calls will wait in the central unassigned queue.');})
        .catch(()=>setText(''));
    },400);
    return ()=>clearTimeout(t);
  },[site.country,site.region,site.district,site.city,site.postalCode]);
  return text?<p className="text-sm text-ink-secondary" role="status">{text}</p>:null;
}

function Editor({data,customer,run,done}:{data:Summary;customer?:Customer;run:Run;done:(id:number)=>void}){
  const [sites,setSites]=useState<Site[]>(customer?data.sites.filter(s=>s.customerId===customer.id):[blank]);
  return <form className="space-y-4" onSubmit={e=>{
    e.preventDefault();
    const fields=Object.fromEntries(new FormData(e.currentTarget));
    void run('customers',{...fields,id:customer?.id??0,version:customer?.version??0,active:fields.active==='on',whatsAppConsent:fields.whatsAppConsent==='on',
      sites:sites.map(x=>({...x,latitude:numberOrNull(x.latitude),longitude:numberOrNull(x.longitude)}))},
      result=>done((result as {id:number}).id));
  }}>
    <section className="panel p-5 space-y-4">
      <div className="field-title"><h2>{customer?'Edit '+code(customer):'New customer'}</h2>
        <label className="flex gap-2"><input type="checkbox" name="active" defaultChecked={customer?.active??true}/>Active</label></div>
      <div className="field-grid">
        {Object.entries(base).map(([key,label])=><label key={key}>{label}<input className="ctl" name={key}
          required={key==='name'} type={key==='email'?'email':'text'} placeholder={['mobile','whatsApp','altMobile'].includes(key)?'+91…':''} defaultValue={String(customer?.[key as keyof Customer]??'')}/></label>)}
        <label className="flex gap-2 items-start col-span-full"><input type="checkbox" name="whatsAppConsent" defaultChecked={customer?.whatsAppConsent??false}/><span>The customer agreed to receive WhatsApp service messages (tickets, visits, completion codes). Nothing is sent without this.</span></label>
        <label>Customer type<select name="category" className="ctl" defaultValue={customer?.category}><option>Company</option><option>Individual</option></select></label>
      </div>
    </section>
    {sites.map((s,i)=><section key={i} className="panel p-5 space-y-3">
      <div className="field-title"><h2>Location {i+1} · Authorized contact</h2>
        {!s.customerId&&sites.length>1&&<button type="button" className="btn-secondary" onClick={()=>setSites(sites.filter((_,j)=>j!==i))}>Remove</button>}</div>
      <div className="field-grid">{(Object.keys(fields) as (keyof typeof fields)[]).map(k=>
        <label key={k}>{fields[k]}<input className="ctl" list={'choices-'+i+k} value={s[k]??''} readOnly={k==='code'&&!!s.customerId}
          type={k==='email'?'email':'text'} required={!optionalSite.includes(k)}
          placeholder={k==='phone'||k==='whatsApp'?'+91…':k==='code'?'e.g. PUN':k==='mapUrl'?'https://maps.google.com/…':''} inputMode={k==='latitude'||k==='longitude'?'decimal':undefined}
          onChange={e=>setSites(sites.map((x,j)=>j===i?{...x,[k]:e.target.value}:x))}/><datalist id={'choices-'+i+k}>{(k==='country'?countries:k==='region'||k==='city'?Array.from(new Set(data.sites.filter(v=>v.country===s.country).map(v=>v[k]).filter(Boolean))):[]).map(value=><option key={value} value={value}/>)}</datalist></label>)} 
      </div>
      <RegionHint site={s}/>
      <button type="button" className="text-xs underline" onClick={()=>setSites(sites.map((x,j)=>j===i?{...x,whatsApp:x.phone}:x))}>Use mobile for WhatsApp</button>
    </section>)}
    <div className="field-title">
      <button type="button" className="btn-secondary" onClick={()=>setSites([...sites,blank])}><Plus size={15}/>Add location</button>
      <div className="flex gap-2"><button type="button" className="btn-secondary" onClick={()=>done(customer?.id??0)}>Cancel</button>
      <button className="btn-primary">Save customer</button></div>
    </div>
  </form>;
}

export function Snapshot({data,c,siteCode}:{data:Summary;c:Customer;siteCode?:string}){
  const sites=data.sites.filter(s=>s.customerId===c.id&&(!siteCode||s.code===siteCode));
  const assets=data.assets.filter(a=>a.customer===c.name&&(!siteCode||a.code===siteCode));
  return <div className="space-y-3">
    <div className="field-title"><Link className="font-semibold underline" to={'/service/customers?customer='+c.id}>{code(c)} · {c.name}</Link>
      <span className="field-tag">{sites.length} {sites.length===1?'location':'locations'} · {assets.length} {assets.length===1?'unit':'units'}</span></div>
    <div className="grid gap-3 lg:grid-cols-2">{sites.map(s=><article className="field-box space-y-2" key={s.code}>
      <b className="flex items-center gap-2"><MapPin size={15}/>{s.site} · {s.code}</b>
      <p>{[s.address,s.city,s.region,s.postalCode,s.country].filter(Boolean).join(', ')}</p>
      <p>{s.contact} · <a className="underline" href={'tel:'+s.phone}>{s.phone}</a> {s.email&&<a href={'mailto:'+s.email}>{s.email}</a>}</p>
      <p className="flex items-center gap-2"><MessageCircle size={15}/>WhatsApp · {s.whatsApp}</p>
      {!assets.some(a=>a.code===s.code)&&<small>No linked equipment at this site.</small>}
      {assets.filter(a=>a.code===s.code).map(a=><div className="field-log" key={a.id}>
        <span>{a.model} · {a.serial}<small>{a.orderNo} · {a.address} {a.subLocation}</small></span>
        <span>{a.coverage}<small>Ends {a.ends.slice(0,10)}</small></span>
      </div>)}
    </article>)}</div>
  </div>;
}

export default function Customers({data,run}:{data:Summary;run:Run}){
  const [params,setParams]=useSearchParams();
  const [q,search]=useState('');
  const c=data.customers.find(x=>x.id===Number(params.get('customer')));
  const filtered=data.customers.filter(x=>[x.name,code(x),...data.sites.filter(s=>s.customerId===x.id).flatMap(s=>Object.values(s)),
    ...data.assets.filter(a=>a.customer===x.name).map(a=>a.serial)].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
  const done=(id:number)=>setParams(id?{customer:String(id)}:{});
  if(params.has('edit') && data.create && (!c||data.edit))return <Editor data={data} customer={c} run={run} done={done}/>;
  if(!c)return <section className="panel">
    <div className="svc-filters customer-search"><Search size={16}/><input className="ctl flex-1" aria-label="Search customers" placeholder="Name, site, mobile or serial number" value={q} onChange={e=>search(e.target.value)}/>
      <span>{filtered.length} customers</span>{data.create&&<button className="btn-primary" onClick={()=>setParams({edit:'new'})}><Plus size={15}/>New customer</button>}</div>
    {filtered.map(x=><button className="w-full text-left field-row" key={x.id} onClick={()=>done(x.id)}>
      <span><b>{x.name}</b><small>{code(x)} · {x.category}</small></span>
      <span>{data.sites.filter(s=>s.customerId===x.id).map(s=>s.site).join(', ')}</span>
      <span>{data.assets.filter(a=>a.customer===x.name).length} units · {data.calls.filter(v=>v.customer===x.name&&v.state!=='Closed').length} open</span>
      <span data-state={x.active?'Serviced':'Pending'} className="field-tag">{x.active?'Active':'Inactive'}</span></button>)}
    {!filtered.length&&<p className="p-6">No matching customers.</p>}
  </section>;
  const visits=data.calls.filter(v=>v.customer===c.name);
  return <div className="space-y-4">
    <div className="flex flex-wrap gap-2"><button className="btn-secondary" onClick={()=>done(0)}>← All customers</button>
      {data.create&&data.edit&&<button className="btn-secondary" onClick={()=>setParams({customer:String(c.id),edit:'1'})}>Edit customer</button>}
      {c.active&&data.create&&<>
        <Link className="btn-secondary" to={'/service/schedule?customer='+c.id+'&register=1'}>Register equipment</Link>
        <Link className="btn-primary" to={'/service/schedule?customer='+c.id}>Plan maintenance</Link>
        <Link className="btn-primary" to={'/service/schedule?customer='+c.id+'&repair=1'}>New corrective call</Link></>}
    </div>
    <section className="panel p-5 space-y-3">
      <Snapshot data={data} c={c}/>
      <p>{c.category} · {c.active?'Active':'Inactive'} {c.billingAddress&&' · '+c.billingAddress}</p>
      <small>{[c.gstin&&'GSTIN '+c.gstin,c.pan&&'PAN '+c.pan,c.terms&&'Payment terms · '+c.terms].filter(Boolean).join(' · ')}</small>
      <p>{[c.primaryContact,c.mobile,c.email,c.customerGroup].filter(Boolean).join(' · ')}</p>
      <p className="text-sm">WhatsApp messages: {c.whatsAppConsent?'customer consent recorded':'no consent recorded, so nothing will be sent'}{c.sapCardCode?' · SAP customer '+c.sapCardCode:''}</p>
      <AttachmentGallery entityType="Customer" entityId={c.id} category="Logo" title="Company logo or photograph" canUpload={data.create} canRemove={data.create}/>
    </section>
    <section className="panel">
      <div className="svc-heading"><h2>Service history · {visits.length}</h2><Link to={'/service/calls?customer='+c.id}>View calls →</Link></div>
      {visits.map(v=><Link key={v.id} className="field-row" to={'/service/calls?id='+v.id}><b>{v.number}</b><span>{v.site} · {v.visitDate.slice(0,10)}</span><span>{v.kind}</span><span className="field-tag" data-state={v.state}>{v.state}</span></Link>)}
    </section>
  </div>;
}
