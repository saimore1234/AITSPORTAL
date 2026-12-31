import {createPortal} from 'react-dom';
import {useCallback,useEffect,useState} from 'react';

import {apiClient} from '../../api/client';
import {erpError} from '../../api/erp';
import './customerLinks.css';

type Kind='Address'|'Contact';
type Linked=Record<string,string>;
type Props={partyType?:'Customer'|'Supplier';gstAddress?:Record<string,string>;customer:string;address:string;contact:string;canCreate:boolean;canUpdate:boolean;onPrimary:(key:string,value:string,details?:Linked)=>void;dirty:boolean};
const fields:Record<Kind,{key:string;label:string;required?:boolean;options?:string[];type?:string}[]>={
 Address:[{key:'address_title',label:'Address title',required:true},{key:'address_type',label:'Address type',required:true,options:['Billing','Shipping','Office','Personal','Plant','Postal','Subsidiary','Shop','Warehouse','Other']},
  {key:'address_line1',label:'Address line 1',required:true},{key:'address_line2',label:'Address line 2'},{key:'city',label:'City',required:true},{key:'state',label:'State'},{key:'country',label:'Country',required:true},{key:'pincode',label:'Postal code'},{key:'gstin',label:'GSTIN'},{key:'email_id',label:'Email',type:'email'},{key:'phone',label:'Phone'}],
 Contact:[{key:'first_name',label:'First name',required:true},{key:'last_name',label:'Last name'},{key:'designation',label:'Designation'},{key:'department',label:'Department'},{key:'email_id',label:'Email',type:'email'},{key:'phone',label:'Phone'},{key:'mobile_no',label:'Mobile'}]
};
export default function CustomerLinks({partyType='Customer',gstAddress,customer,address,contact,canCreate,canUpdate,onPrimary,dirty}:Props){
 const [data,set]=useState<{addresses:string[];contacts:string[];addressDetails?:Linked[];contactDetails?:Linked[]}>({addresses:[],contacts:[]});
 const [kind,open]=useState<Kind|null>(null);const [editing,setEditing]=useState<Linked>();const [err,error]=useState('');const [busy,lock]=useState(false);
 const [choices,setChoices]=useState<Record<string,string[]>>({});
 const [optionsReady,ready]=useState(false);
 const [country,setCountry]=useState("");
 useEffect(()=>{
  if(kind!=='Address')return;
  const ctrl=new AbortController();ready(false);setCountry(gstAddress?.country||"");
  apiClient.get('/erp/customer-links/address-options',{signal:ctrl.signal,params:{partyType}}).then(r=>{
   setChoices(r.data.data);ready(true);
  }).catch(()=>{if(!ctrl.signal.aborted)error('Could not load ERPNext address options. Close and reopen to retry.')});
  return()=>ctrl.abort();
 },[kind,partyType]);
 const load=useCallback(async()=>{if(!customer)return;try{const r=await apiClient.get('/erp/customer-links',{params:{customer,partyType}});set(r.data.data);error('')}catch(e){error(erpError(e))}},[customer,partyType]);
 useEffect(()=>{set({addresses:[],contacts:[]});void load()},[load]);
 async function create(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();if(!kind||busy)return;const form=Object.fromEntries(new FormData(e.currentTarget).entries());
  lock(true);error('');try{await apiClient.post('/erp/customer-links',{customer,partyType,kind,name:editing?.name,fields:form});open(null);setEditing(undefined);await load()}catch(e){error(erpError(e))}finally{lock(false)}
 }
 async function primary(k:Kind,name:string){
  if(busy)return;lock(true);error('');try{await apiClient.post('/erp/customer-links/primary',{customer,partyType,kind:k,name});onPrimary((partyType==='Supplier'?'supplier':'customer')+(k==='Address'?'_primary_address':'_primary_contact'),name,(k==='Address'?data.addressDetails:data.contactDetails)?.find(d=>d.name===name))}catch(e){error(erpError(e))}finally{lock(false)}
 }

 return <section className="ed-customer-links">
  <h3>Address and Contact</h3>{!customer&&<p role="status">Save and sync the {partyType.toLowerCase()} to ERPNext to add addresses and contacts.</p>}{err&&<p role="alert">{err}</p>}
  {gstAddress&&!data.addressDetails?.some(d=>!!d.address_line1 && d.address_line1===gstAddress.address_line1)&&<div className="ed-muted" role="status">
    <strong>GST address</strong>
    <p>{[gstAddress.address_line1,gstAddress.address_line2,[gstAddress.city,gstAddress.state,gstAddress.pincode].filter(Boolean).join(' '),gstAddress.country].filter(Boolean).join(', ')}</p>
    <p>Review this address in New Address before linking it to the party.</p>
    {customer&&canCreate&&<button type="button" className="doc-secondary" onClick={()=>{error('');setEditing(undefined);open('Address')}}>Add GST address</button>}
  </div>}
  <div className="ed-customer-link-grid">{(['Address','Contact'] as Kind[]).map(k=>{
   const list=k==='Address'?data.addresses:data.contacts;
   return <div key={k}><h4>{k==='Address'?'Addresses':'Contacts'}</h4>
    {!list.length&&<p>No {k.toLowerCase()} added yet.</p>}
    {list.map(n=>{
      const d=(k==='Address'?data.addressDetails:data.contactDetails)?.find(x=>x.name===n);
      const primary=n===(k==='Address'?address:contact);
      return <article className="ed-linked-card" key={n}>
        <div className="ed-linked-card-head"><strong>{k==='Address'?(d?.address_title||n):([d?.first_name,d?.last_name].filter(Boolean).join(' ')||n)}{k==='Address'&&d?.address_type?' · '+d.address_type:''}</strong>
        {canUpdate&&<button type="button" className="doc-secondary" onClick={()=>{error('');setEditing(d||{name:n});open(k)}}>Edit</button>}</div>
        {primary&&<small>Primary {k}</small>}
        {k==='Address'?<p>{[d?.address_line1,d?.address_line2,d?.city,d?.state,d?.pincode,d?.country].filter(Boolean).join(', ')}{d?.gstin&&<><br/>GSTIN: {d.gstin}</>}</p>
          :<p>{[d?.mobile_no,d?.phone,d?.email_id,d?.designation].filter(Boolean).join(' · ')}</p>}
      </article>
    })}
    {<button type="button" className="doc-secondary" disabled={!customer||!canCreate} onClick={()=>{error('');setEditing(undefined);open(k)}}>New {k}</button>}</div>
  })}</div>
  <h3>Primary Address and Contact</h3>
  <div className="ed-customer-link-grid">{(['Address','Contact'] as Kind[]).map(k=><label key={k}>{partyType} Primary {k}
   <select className="input-field" value={k==='Address'?address:contact} disabled={!customer||!canUpdate||busy||dirty}
    onChange={e=>void primary(k,e.target.value)}><option value="" disabled>Select {k.toLowerCase()}</option>
    {(k==='Address'?data.addresses:data.contacts).map(n=><option key={n} value={n}>{n}</option>)}</select></label>)}</div>
  {dirty&&customer&&<p>Save pending party changes before selecting a primary record.</p>}
  {kind&&createPortal(<div className="ed-link-overlay"><section role="dialog" aria-modal="true" aria-label={'New '+kind} className="ed-link-dialog">
   <h3>{editing?'Edit':'New'} {kind}</h3><p>Linked to {customer}</p>
   <form key={kind} onSubmit={e=>void create(e)}><div className="ed-customer-link-grid">{fields[kind].map(f=><label key={f.key}>{f.label}{f.required&&' *'}
    {(f.key==="state"&&country.toLowerCase()==="india"&&!choices.state&&choices.indiaStates)||choices[f.key]||f.options?<select className="input-field" name={f.key} required={f.required} onChange={e=>{if(f.key==="country")setCountry(e.target.value)}} key={f.key==="state"?country:f.key} defaultValue={editing?.[f.key]||(f.key==='address_type'?'Billing':(kind==='Address'?gstAddress?.[f.key]:'')||'')}>
      {f.key!=='address_type'&&<option value="">Select {f.label.toLowerCase()}</option>}
      {(choices[f.key]||(f.key==="state"&&country.toLowerCase()==="india"?choices.indiaStates:undefined)||f.options||[]).map(o=><option key={o}>{o}</option>)}</select>:
     <input className="input-field" name={f.key} defaultValue={editing?.[f.key]||(kind==='Address'?gstAddress?.[f.key]:'')||''} type={f.type||'text'} required={f.required} maxLength={300} onChange={e=>{if(f.key==="country")setCountry(e.target.value)}}/>}</label>)}</div>
    {err&&<p role="alert">{err}</p>}<div className="ed-link-actions"><button type="button" className="doc-secondary" disabled={busy} onClick={()=>{open(null);setEditing(undefined)}}>Cancel</button>
    <button className="doc-primary" disabled={busy||(kind==='Address'&&!optionsReady)}>{busy?'Saving…':'Save '+kind}</button></div></form>
  </section></div>,document.body)}
 </section>;
}




