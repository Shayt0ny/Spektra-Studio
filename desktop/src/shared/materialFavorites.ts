const KEY='studio.materialFavorites.v1';
export const MATERIAL_FAVORITES_EVENT='studio-material-favorites';
export function materialFavorites():string[] {
  try {const v:unknown=JSON.parse(localStorage.getItem(KEY)??'[]');return Array.isArray(v)?[...new Set(v.filter((id):id is string=>typeof id==='string'&&id.length<160))].slice(0,512):[];} catch{return [];}
}
export function toggleMaterialFavorite(id:string):string[] {
  const old=materialFavorites(),next=old.includes(id)?old.filter(x=>x!==id):[id,...old].slice(0,512);
  try{localStorage.setItem(KEY,JSON.stringify(next));}catch{/* The picker remains usable when storage is unavailable. */}
  window.dispatchEvent(new Event(MATERIAL_FAVORITES_EVENT));return next;
}
