import {getCountries, getCountryCallingCode, type CountryCode} from 'libphonenumber-js/max'
import {international} from '../../customer/CountryPhone'
import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../../../api/client';
import { FlowPage as ServicePage } from '../kit/FlowPage';
import { errorMessage } from './Items';
import './field.css';

type Tech = { email?:string;address?:string;country?:string;photo?:string; username: string; displayName: string; mobile: string | null; whatsApp: string | null; available: boolean; maxVisitsPerDay: number; active: boolean; openCalls: number };
type Data = { technicians: Tech[]; regions: { username: string; regionId: number }[]; skills: { username: string; skill: string }[] };
type Region = { id: number; code: string; name: string };

export default function Technicians() {
  const [data, setData] = useState<Data>();
  const [regions, setRegions] = useState<Region[]>([]);
  const [users, setUsers] = useState<string[]>([]);
  const [editing, setEditing] = useState<Partial<Tech> | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(() => { apiClient.get('/service/technicians').then(r => setData(r.data.data)).catch(e => setError(errorMessage(e))); }, []);
  useEffect(load, [load]);
  useEffect(() => {
    apiClient.get('/service/regions').then(r => setRegions(r.data.data.regions)).catch(() => undefined);
    apiClient.get('/service').then(r => setUsers(r.data.data.staff ?? [])).catch(() => undefined);
  }, []);

  function edit(t: Partial<Tech>) { setEditing(t); setError(''); setPicked((data?.regions ?? []).filter(r => r.username === t.username).map(r => r.regionId)); }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => String(f.get(k) ?? '').trim();
    try {
      const country=s('country') as CountryCode
      const mobile=international(s('mobile'),country)
      const whatsApp=s('whatsApp')?international(s('whatsApp'),country):null
      if(!mobile||(s('whatsApp')&&!whatsApp)){setError('Check the numbers and selected country.');return}
      let photo=editing?.photo
      const file=f.get('profile')
      if(file instanceof File && file.size){
        if(file.size>10000000) {setError("Choose an image under 10 MB.");return}
        const img=await createImageBitmap(file)
        const canvas=document.createElement('canvas')
        canvas.width=canvas.height=200
        const side=Math.min(img.width,img.height)
        canvas.getContext('2d')!.drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,0,0,200,200)
        img.close()
        photo=canvas.toDataURL('image/jpeg',.86)
      }
      await apiClient.post('/service/technicians', {
        photo,email:s('email'),address:s('address'),country:s('country').toUpperCase(),
        username: s('username'), displayName: s('displayName'), mobile, whatsApp,
        available: f.get('available') === 'on', maxVisitsPerDay: +s('max'), active: f.get('active') === 'on', regionIds: picked,
        skills: s('skills').split(',').map(x => x.trim()).filter(Boolean),
      });
      setEditing(null); load();
    } catch (err) { setError(errorMessage(err)); }
  }
  const skillsOf = (u?: string) => (data?.skills ?? []).filter(x => x.username === u).map(x => x.skill).join(', ');

  if (editing) return (
    <ServicePage title={editing.username ? `Edit ${editing.displayName}` : 'New technician'} trail={['Settings', 'Technicians']}>
      <form className="panel p-5 space-y-4" onSubmit={e => void submit(e)}>
        <div className="field-grid">
          <p className="col-span-full text-sm">Use a unique <a className="text-blue-700 underline" href="/administration/users">portal account</a> with the Service Technician role. The employee signs in with its username and password.</p>
          <label>Technician ID / portal user<input className="ctl" name="username" list="tech-users" required defaultValue={editing.username ?? ''} readOnly={!!editing.username} /></label>
          <label>Display name<input className="ctl" name="displayName" required maxLength={120} defaultValue={editing.displayName ?? ''} /></label>
          <label>Email<input type="email" className="ctl" name="email" maxLength={160} defaultValue={editing.email??''}/></label>
          <label>Address<input className="ctl" name="address" maxLength={300} defaultValue={editing.address??''}/></label>
          <label>Country code<select className="ctl" name="country" required defaultValue={editing.country||'IN'}>{getCountries().map(code=><option key={code} value={code}>{code} +{getCountryCallingCode(code)}</option>)}</select></label>
          <label>Profile photo<input type="file" accept="image/*" name="profile" className="ctl"/></label>
          <label>Mobile<input required className="ctl" name="mobile" maxLength={20} defaultValue={editing.mobile ?? ''} placeholder="+91…" /></label>
          <label>WhatsApp number<input className="ctl" name="whatsApp" maxLength={20} defaultValue={editing.whatsApp ?? ''} /></label>
          <label>Visits per day (max)<input className="ctl" name="max" type="number" min={1} max={30} defaultValue={editing.maxVisitsPerDay ?? 6} /></label>
          <label>Skills (comma separated)<input className="ctl" name="skills" defaultValue={skillsOf(editing.username)} placeholder="Boiler, RO plant, Chiller" /></label>
        </div>
        <datalist id="tech-users">{users.map(u => <option key={u} value={u} />)}</datalist>
        <fieldset className="space-y-1"><legend className="text-sm mb-1">Regions covered</legend>
          {regions.map(r => <label key={r.id} className="flex gap-2 items-center"><input type="checkbox" checked={picked.includes(r.id)}
            onChange={e => setPicked(e.target.checked ? [...picked, r.id] : picked.filter(x => x !== r.id))} />{r.name}</label>)}
        </fieldset>
        <div className="flex gap-6"><label className="flex gap-2 items-center"><input type="checkbox" name="available" defaultChecked={editing.available ?? true} />Available</label>
          <label className="flex gap-2 items-center"><input type="checkbox" name="active" defaultChecked={editing.active ?? true} />Active</label></div>
        {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
        <div className="flex gap-2"><button className="btn-primary">Save technician</button><button type="button" className="btn" onClick={() => setEditing(null)}>Cancel</button></div>
      </form>
    </ServicePage>
  );
  return (
    <ServicePage title="Technicians" subtitle="Who can be assigned, where, and for what" trail={['Settings']}
      actions={<button className="btn-primary" onClick={() => edit({})}>New technician</button>}>
      {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
      <section className="panel p-0 overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="text-left"><th className="p-3">Name</th><th>Mobile</th><th>Regions</th><th>Skills</th><th>Open calls</th><th>Status</th><th /></tr></thead>
        <tbody>{(data?.technicians ?? []).map(t => (
          <tr key={t.username} className="border-t"><td className="p-3 font-medium">{t.photo&&<img className="h-10 w-10 rounded-full" src={t.photo} alt=""/>}{t.displayName}<div className="opacity-70">{t.username}</div></td><td>{t.mobile ?? '—'}</td>
            <td>{data!.regions.filter(r => r.username === t.username).map(r => regions.find(x => x.id === r.regionId)?.name).filter(Boolean).join(', ') || '—'}</td>
            <td>{skillsOf(t.username) || '—'}</td><td>{t.openCalls}</td><td>{!t.active ? 'Inactive' : t.available ? 'Available' : 'Unavailable'}</td>
            <td className="pr-3"><button className="btn" onClick={() => edit(t)}>Edit</button></td></tr>))}
          {data && data.technicians.length === 0 && <tr><td colSpan={7} className="p-6 text-center opacity-70">No technicians yet.</td></tr>}
        </tbody></table></section>
    </ServicePage>
  );
}
