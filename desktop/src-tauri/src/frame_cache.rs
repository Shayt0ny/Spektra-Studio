//! Bounded persistent display pictures. These bytes are NEVER decoded engine
//! input, negative-cache data, export input, or neutral-picker samples.
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::fs::{self, File, FileTimes, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_IMAGE: usize = 64 * 1024 * 1024;
const MAX_HEADER: usize = 1024 * 1024;
// Recipes can embed bounded PNG logos; cached pixel metadata stays small.
const MAX_CONFIGURATION: usize = 64 * 1024 * 1024;
const DEFAULT_CAP: u64 = 4 * 1024 * 1024 * 1024;
static SERIAL: AtomicU64 = AtomicU64::new(0);
static IO: Mutex<()> = Mutex::new(());
// Only metadata/atomic commits use IO. Pixel hashing, reads, writes and fsync
// run outside it. Each root has an epoch so a clear/move cannot resurrect a
// file whose staging began before that maintenance operation.
static ROOTS: Mutex<BTreeMap<PathBuf, RootState>> = Mutex::new(BTreeMap::new());
#[derive(Default)]
struct RootState { epoch: u64, index: Option<CacheIndex>, #[cfg(test)] scans: u64 }
#[derive(Clone)]
struct Indexed { bytes:u64, touched:SystemTime, family:Option<String> }
#[derive(Default)]
struct CacheIndex {
    entries:BTreeMap<PathBuf,Indexed>,
    order:BTreeSet<(SystemTime,PathBuf)>,
    families:BTreeMap<String,BTreeSet<(SystemTime,PathBuf)>>,
    bytes:u64,
}
impl CacheIndex {
    fn remove(&mut self,path:&Path)->Option<Indexed>{
        let old=self.entries.remove(path)?;self.bytes=self.bytes.saturating_sub(old.bytes);
        self.order.remove(&(old.touched,path.to_path_buf()));
        if let Some(family)=&old.family {if let Some(items)=self.families.get_mut(family){items.remove(&(old.touched,path.to_path_buf()));if items.is_empty(){self.families.remove(family);}}}
        Some(old)
    }
    fn insert(&mut self,path:PathBuf,entry:Indexed){
        self.remove(&path);self.bytes+=entry.bytes;self.order.insert((entry.touched,path.clone()));
        if let Some(family)=&entry.family{self.families.entry(family.clone()).or_default().insert((entry.touched,path.clone()));}
        self.entries.insert(path,entry);
    }
    fn touch(&mut self,path:&Path){if let Some(mut entry)=self.remove(path){entry.touched=SystemTime::now();self.insert(path.to_path_buf(),entry);}}
}

pub struct FrameCache { pub dir: PathBuf }
fn plain(md: &fs::Metadata) -> bool {
    if md.file_type().is_symlink() { return false; }
    #[cfg(windows)]
    { use std::os::windows::fs::MetadataExt; if md.file_attributes() & 0x400 != 0 { return false; } }
    true
}
fn owned(name: &str) -> bool {
    name.len()==69 && name.ends_with(".spfc") && name[..64].bytes().all(|b| b.is_ascii_hexdigit())
}
fn digest(data: &[u8]) -> String { format!("{:x}", Sha256::digest(data)) }
fn ticks(time: SystemTime) -> String { time.duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos().to_string() }

/// Keys include current filesystem identity, never a stale frontend stat.
pub fn key(descriptor: &Value, engine: &str) -> Result<String,String> {
    let sources=descriptor["sources"].as_array().ok_or("Cache sources are missing")?;
    if sources.is_empty() || sources.len()>3 || engine.is_empty() { return Err("Invalid cache identity".into()); }
    if !matches!(descriptor["kind"].as_str(),Some("print"|"original")) { return Err("Invalid cache kind".into()); }
    let mut identities=Vec::new();
    for source in sources {
        let path=PathBuf::from(source.as_str().ok_or("Invalid cache source")?);
        if !path.is_absolute() { return Err("Cache sources must be absolute".into()); }
        let md=fs::metadata(&path).map_err(|e|e.to_string())?;
        if !md.is_file() { return Err("Cache source is not a file".into()); }
        identities.push(json!({"path":crate::files::standardized(&path),"size":md.len(),
            "modified":ticks(md.modified().map_err(|e|e.to_string())?),
            "created":md.created().ok().map(ticks),"identity":crate::files::identity(&path)}));
    }
    let bytes=serde_json::to_vec(&json!({"schema":1,"engine":engine,"sources":identities,
        "kind":descriptor["kind"],"configuration":descriptor["configuration"]})).map_err(|e|e.to_string())?;
    if bytes.len()>MAX_CONFIGURATION { return Err("Cache key exceeds limit".into()); }
    Ok(digest(&bytes))
}

fn valid_image(header: &Value, bytes: usize) -> bool {
    let image=&header["image"];
    let Some(w)=image["width"].as_u64() else{return false};
    let Some(h)=image["height"].as_u64() else{return false};
    let bpp=match image["format"].as_str(){Some("rgba8")=>4,Some("rgba16")=>8,_=>return false};
    w>0&&h>0&&w<=16384&&h<=16384&&w*h*bpp==bytes as u64&&bytes<=MAX_IMAGE
        &&matches!(image["colorSpace"].as_str(),Some("sRGB"|"Display P3"))
}

impl FrameCache {
    fn epoch(&self)->Result<u64,String>{Ok(ROOTS.lock().map_err(|e|e.to_string())?.entry(self.dir.clone()).or_default().epoch)}
    fn invalidate(&self)->Result<(),String>{let mut roots=ROOTS.lock().map_err(|e|e.to_string())?;let state=roots.entry(self.dir.clone()).or_default();state.epoch=state.epoch.wrapping_add(1);state.index=None;Ok(())}
    fn index<'a>(&self,state:&'a mut RootState)->Result<&'a mut CacheIndex,String>{
        if state.index.is_none(){
            #[cfg(test)] {state.scans+=1;}
            let mut index=CacheIndex::default();
            for(path,bytes,touched)in self.entries()?{
                // One lazy header scan per cache root/maintenance generation,
                // never N file opens for each subsequent photograph write.
                let family=(||{
                    let mut f=File::open(&path).ok()?;let mut head=[0;12];f.read_exact(&mut head).ok()?;
                    if &head[..4]!=b"SPFC"{return None;}let n=u32::from_le_bytes(head[4..8].try_into().ok()?)as usize;if n>MAX_HEADER{return None;}
                    let mut data=vec![0;n];f.read_exact(&mut data).ok()?;let header:Value=serde_json::from_slice(&data).ok()?;
                    header["metadata"]["family"].as_str().filter(|s|s.len()<=4096).map(|s|digest(s.as_bytes()))
                })();
                index.insert(path,Indexed{bytes,touched,family});
            }state.index=Some(index);
        }Ok(state.index.as_mut().unwrap())
    }
    fn delete_indexed(index:&mut CacheIndex,path:&Path)->Result<(),String>{
        match fs::remove_file(path){Ok(())=>{},Err(e)if e.kind()==std::io::ErrorKind::NotFound=>{},Err(e)=>return Err(e.to_string())}
        index.remove(path);Ok(())
    }
    fn trim_index(index:&mut CacheIndex,cap:u64)->Result<(),String>{
        while index.bytes>cap{let Some((_,path))=index.order.first().cloned()else{break};Self::delete_indexed(index,&path)?;}Ok(())
    }
    // Retain the preference when an external drive goes away. Never create
    // an empty folder on a replacement drive or redirect writes by default.
    fn checked_location(&self) -> Result<(PathBuf, bool), String> {
        let config = self.dir.join("location.json");
        let md = match fs::symlink_metadata(&config) {
            Ok(md) => md,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((self.dir.clone(), true)),
            Err(e) => return Err(e.to_string()),
        };
        if !md.is_file() || !plain(&md) || md.len() > 4096 {
            return Err("Invalid cache location configuration".into());
        }
        let value: Value = serde_json::from_slice(&fs::read(config).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
        let path = PathBuf::from(value["path"].as_str().ok_or("Invalid cache location")?);
        if path == self.dir { return Ok((path, true)); }
        if !path.is_absolute() || path.file_name().and_then(|n| n.to_str()) != Some("Frames-v1") {
            return Err("Invalid cache location".into());
        }
        let Ok(dir) = fs::symlink_metadata(&path) else { return Ok((path, false)); };
        let marker = path.join(".spektra-cache");
        if !dir.is_dir() || !plain(&dir) ||
            !fs::symlink_metadata(&marker).is_ok_and(|m| m.is_file() && plain(&m) && m.len() < 128) ||
            fs::read(marker).ok().as_deref() != Some(b"Spektra Studio preview cache v1") {
            return Err("The selected folder is not a valid preview cache.".into());
        }
        Ok((path, true))
    }
    fn location(&self) -> Result<PathBuf, String> {
        let (dir, available) = self.checked_location()?;
        if !available { return Err("The selected preview cache is offline. Reconnect its drive or restore the default location.".into()); }
        Ok(dir)
    }
    fn prepare(&self) -> Result<PathBuf, String> {
        let dir = self.location()?;
        if dir == self.dir {
            if let Ok(md) = fs::symlink_metadata(&dir) {
                if !md.is_dir() || !plain(&md) { return Err("Cache root must be a plain directory".into()); }
            } else {
                fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            }
        }
        Ok(dir)
    }
    fn cap(&self) -> u64 {
        // Keep preferences reachable even when a removable cache drive is gone.
        let path=self.dir.join("settings.json");
        if !fs::symlink_metadata(&path).is_ok_and(|m|m.is_file()&&plain(&m)&&m.len()<4096){return DEFAULT_CAP;}
        fs::read(path).ok()
            .and_then(|b|serde_json::from_slice::<Value>(&b).ok())
            .and_then(|v|v["cap_bytes"].as_u64()).filter(|n|*n<=64*1024*1024*1024).unwrap_or(DEFAULT_CAP)
    }
    fn entries(&self)->Result<Vec<(PathBuf,u64,SystemTime)>,String>{
        let dir=self.prepare()?;let mut items=Vec::new();
        for e in fs::read_dir(dir).map_err(|e|e.to_string())? {
            let e=e.map_err(|e|e.to_string())?;
            if !owned(&e.file_name().to_string_lossy()){continue;}
            let md=fs::symlink_metadata(e.path()).map_err(|e|e.to_string())?;
            if md.is_file()&&plain(&md){items.push((e.path(),md.len(),md.modified().unwrap_or(UNIX_EPOCH)));}
        }Ok(items)
    }
    fn trim(&self,cap:u64)->Result<(),String>{
        let mut items=self.entries()?;items.sort_by_key(|i|i.2);
        let mut bytes: u64=items.iter().map(|i|i.1).sum();
        for (path,size,_) in items { if bytes<=cap {break;} fs::remove_file(path).map_err(|e|e.to_string())?;bytes=bytes.saturating_sub(size); }
        Ok(())
    }
    pub fn status(&self)->Result<Value,String>{
        let _lock=IO.lock().map_err(|e|e.to_string())?;
        let cap = self.cap();
        let (dir, available) = self.checked_location()?;
        let (bytes, entries) = if available {
            let mut roots = ROOTS.lock().map_err(|e| e.to_string())?;
            let index = self.index(roots.entry(self.dir.clone()).or_default())?;
            Self::trim_index(index, cap)?;
            (index.bytes, index.entries.len())
        } else {
            self.invalidate()?;
            (0, 0)
        };
        Ok(json!({"available":available,"cap_bytes":cap,"bytes":bytes,"entries":entries,
            "max_entry_bytes":MAX_IMAGE,"path":dir,"default_path":self.dir}))
    }
    pub fn configure(&self,cap:u64)->Result<(),String>{
        if cap>64*1024*1024*1024{return Err("Cache limit must be between 0 and 64 GiB".into());}
        let _lock=IO.lock().map_err(|e|e.to_string())?;self.invalidate()?;self.prepare()?;
        self.atomic(&self.dir.join("settings.json"),&serde_json::to_vec(&json!({"cap_bytes":cap})).unwrap(),&[])?;
        self.trim(cap)
    }
    pub fn clear(&self)->Result<(),String>{
        let _lock=IO.lock().map_err(|e|e.to_string())?;self.invalidate()?;self.trim(0)
    }
    pub fn relocate(&self,parent:Option<&Path>)->Result<(),String>{
        let _lock=IO.lock().map_err(|e|e.to_string())?;
        let target=match parent{Some(p)if p.is_absolute()&&p.is_dir()=>p.join("Spektra-Studio-Cache").join("Frames-v1"),Some(_)=>return Err("Choose an existing absolute cache folder".into()),None=>self.dir.clone()};
        fs::create_dir_all(&self.dir).map_err(|e|e.to_string())?;
        let old=self.location().ok();let cap=self.cap();
        if old.as_ref()==Some(&target){return Ok(());}
        if old.as_ref().is_some_and(|p|target.starts_with(p)){return Err("Choose a folder outside the current preview cache".into());}
        if let Ok(md)=fs::symlink_metadata(&target){
            if !md.is_dir()||!plain(&md){return Err("Cache destination is not a plain directory".into());}
            if target!=self.dir&&fs::read(target.join(".spektra-cache")).ok().as_deref()!=Some(b"Spektra Studio preview cache v1")&&fs::read_dir(&target).map_err(|e|e.to_string())?.next().is_some(){return Err("Cache destination already contains unrelated files".into());}
        }
        fs::create_dir_all(&target).map_err(|e|e.to_string())?;
        self.invalidate()?;
        // Probe the new root before committing. Derived previews are rebuilt;
        // no photo, sidecar, API connection or export is moved.
        self.atomic(&target.join(".spektra-cache"),b"Spektra Studio preview cache v1",&[])?;
        self.atomic(&target.join("settings.json"),&serde_json::to_vec(&json!({"cap_bytes":cap})).unwrap(),&[])?;
        let previous=self.entries().unwrap_or_default();
        self.atomic(&self.dir.join("location.json"),&serde_json::to_vec(&json!({"path":target})).unwrap(),&[])?;
        // Whitelisted cache entries only; never recurse through a user folder.
        let mut failed=0;for(path,_,_)in previous{if fs::remove_file(path).is_err(){failed+=1;}}
        if failed>0{return Err(format!("Cache location changed, but {failed} old preview files are still in use. Close other running versions before cleaning the previous preview cache. / 缓存位置已切换，但 {failed} 个旧预览仍被占用，请先退出其他运行中的版本。"));}
        Ok(())
    }
    fn stage(&self,path:&Path,header:&[u8],payload:&[u8])->Result<PathBuf,String>{
        let temp=path.parent().ok_or("Invalid cache path")?.join(format!(".frame-{}-{}.partial",std::process::id(),SERIAL.fetch_add(1,Ordering::Relaxed)));
        let result=(||{
            let mut f=OpenOptions::new().write(true).create_new(true).open(&temp).map_err(|e|e.to_string())?;
            f.write_all(header).and_then(|_|f.write_all(payload)).and_then(|_|f.sync_all()).map_err(|e|e.to_string())?;
            drop(f);Ok(temp.clone())
        })();if result.is_err(){let _=fs::remove_file(temp);}result
    }
    fn atomic(&self,path:&Path,header:&[u8],payload:&[u8])->Result<(),String>{
        let temp=self.stage(path,header,payload)?;let result=fs::rename(&temp,path).map_err(|e|e.to_string());if result.is_err(){let _=fs::remove_file(temp);}result
    }
    pub fn store(&self,key:&str,metadata:&Value,payload:&[u8])->Result<bool,String>{
        self.store_staged(key,metadata,payload,||{})
    }
    fn store_staged(&self,key:&str,metadata:&Value,payload:&[u8],after_stage:impl FnOnce())->Result<bool,String>{
        if key.len()!=64||!key.bytes().all(|b|b.is_ascii_hexdigit()){return Err("Invalid cache key".into());}
        if !valid_image(metadata,payload.len()){return Ok(false);}
        let (epoch,dir,cap)={let _lock=IO.lock().map_err(|e|e.to_string())?;(self.epoch()?,self.prepare()?,self.cap())};
        let h=serde_json::to_vec(&json!({"version":1,"key":key,"checksum":digest(payload),"metadata":metadata})).map_err(|e|e.to_string())?;
        if h.len()>MAX_HEADER || payload.len()as u64+h.len()as u64+12>cap{return Ok(false);}
        let mut head=Vec::with_capacity(h.len()+12);head.extend_from_slice(b"SPFC");head.extend_from_slice(&(h.len()as u32).to_le_bytes());
        head.extend_from_slice(&(payload.len()as u32).to_le_bytes());head.extend_from_slice(&h);
        let path=dir.join(format!("{key}.spfc"));
        if fs::symlink_metadata(&path).is_ok_and(|md|!plain(&md)){return Err("Cache entry is not a plain file".into());}
        let temp=self.stage(&path,&head,payload)?;
        after_stage();
        let result=(||{
            let _lock=IO.lock().map_err(|e|e.to_string())?;
            if self.epoch()?!=epoch||self.location()?!=dir||payload.len()as u64+head.len()as u64>self.cap(){return Ok(false);}
            if fs::symlink_metadata(&path).is_ok_and(|md|!plain(&md)){return Err("Cache entry is not a plain file".into());}
            let mut roots=ROOTS.lock().map_err(|e|e.to_string())?;let index=self.index(roots.entry(self.dir.clone()).or_default())?;
            fs::rename(&temp,&path).map_err(|e|e.to_string())?;
            let family=metadata["family"].as_str().filter(|s|s.len()<=4096).map(|s|digest(s.as_bytes()));
            index.insert(path.clone(),Indexed{bytes:payload.len()as u64+head.len()as u64,touched:SystemTime::now(),family:family.clone()});
            if let Some(family)=family{
                let old=index.families.get(&family).map(|items|items.iter().rev().skip(2).map(|(_,p)|p.clone()).collect::<Vec<_>>()).unwrap_or_default();
                for p in old{Self::delete_indexed(index,&p)?;}
            }
            Self::trim_index(index,self.cap())?;Ok(true)
        })();
        let _=fs::remove_file(temp);result
    }
    pub fn load(&self,key:&str)->Result<Option<(Value,Vec<u8>)>,String>{
        if key.len()!=64||!key.bytes().all(|b|b.is_ascii_hexdigit()){return Err("Invalid cache key".into());}
        let (epoch,path)={
            let Ok(_lock)=IO.try_lock()else{return Ok(None)};
            if self.cap()==0{return Ok(None);}(self.epoch()?,self.prepare()?.join(format!("{key}.spfc")))
        };
        let Ok(md)=fs::symlink_metadata(&path)else{return Ok(None)};
        if !md.is_file()||!plain(&md){return Ok(None);}
        let result=(||{
            if md.len()>MAX_IMAGE as u64+MAX_HEADER as u64+12{return Err("Oversize cache".to_string());}
            let mut f=OpenOptions::new().read(true).write(true).open(&path).map_err(|e|e.to_string())?;let mut head=[0u8;12];f.read_exact(&mut head).map_err(|e|e.to_string())?;
            if &head[..4]!=b"SPFC"{return Err("Cache magic".into());}
            let h=u32::from_le_bytes(head[4..8].try_into().unwrap())as usize;let p=u32::from_le_bytes(head[8..12].try_into().unwrap())as usize;
            if h>MAX_HEADER||p>MAX_IMAGE||md.len()!=(12+h+p)as u64{return Err("Cache bounds".into());}
            let mut header=vec![0;h];f.read_exact(&mut header).map_err(|e|e.to_string())?;
            let header:Value=serde_json::from_slice(&header).map_err(|e|e.to_string())?;
            if header["version"]!=1||header["key"]!=key||!valid_image(&header["metadata"],p){return Err("Cache schema".into());}
            let mut payload=vec![0;p];f.read_exact(&mut payload).map_err(|e|e.to_string())?;
            if header["checksum"].as_str()!=Some(digest(&payload).as_str()){return Err("Cache checksum".into());}
            let _=f.set_times(FileTimes::new().set_modified(SystemTime::now()));
            Ok((header["metadata"].clone(),payload))
        })();
        let Ok(_lock)=IO.try_lock()else{return Ok(None)};
        if self.epoch()?!=epoch{return Ok(None);}
        match result{
            Ok(v)=>{if let Some(index)=ROOTS.lock().map_err(|e|e.to_string())?.entry(self.dir.clone()).or_default().index.as_mut(){index.touch(&path);}Ok(Some(v))},
            Err(_)=>{let unchanged=fs::metadata(&path).is_ok_and(|now|now.len()==md.len()&&now.modified().ok()==md.modified().ok());if unchanged{let _=fs::remove_file(&path);if let Some(index)=ROOTS.lock().map_err(|e|e.to_string())?.entry(self.dir.clone()).or_default().index.as_mut(){index.remove(&path);}}Ok(None)}
        }
    }
}

/// Fingerprint actual native code and every staged resource. The caller caches
/// this once per application launch; a new build cannot reuse old image data.
pub fn engine_fingerprint(program:&Path,resources:&Path)->Result<String,String>{
    fn walk(root:&Path,files:&mut Vec<PathBuf>)->Result<(),String>{
        for e in fs::read_dir(root).map_err(|e|e.to_string())?{
            let e=e.map_err(|e|e.to_string())?;let md=fs::symlink_metadata(e.path()).map_err(|e|e.to_string())?;
            if !plain(&md){return Err("Reparse resources cannot be fingerprinted".into());}
            if md.is_dir(){walk(&e.path(),files)?;}else if md.is_file(){files.push(e.path());}
        }Ok(())
    }
    let mut resources_files=Vec::new();walk(resources,&mut resources_files)?;
    let mut files=vec![("host".to_string(),program.to_path_buf())];
    for path in resources_files{let name=path.strip_prefix(resources).map_err(|e|e.to_string())?.to_string_lossy().replace('\\',"/");files.push((format!("resources/{name}"),path));}
    if let Some(parent)=program.parent(){let candidate=parent.join("spektralab-raw-candidate.dll");if candidate.is_file(){files.push(("raw-candidate".into(),candidate));}}
    files.sort_by(|a,b|a.0.cmp(&b.0));
    let mut hash=Sha256::new();let mut chunk=[0u8;65536];
    for (name,path) in files {hash.update((name.len()as u64).to_le_bytes());hash.update(name.as_bytes());let mut f=File::open(path).map_err(|e|e.to_string())?;hash.update(f.metadata().map_err(|e|e.to_string())?.len().to_le_bytes());
        loop{let n=f.read(&mut chunk).map_err(|e|e.to_string())?;if n==0{break;}hash.update(&chunk[..n]);}}
    Ok(format!("{:x}",hash.finalize()))
}

#[cfg(test)]mod tests{
    use super::*;
    static CACHE_TEST_LOCK:Mutex<()>=Mutex::new(());
    fn fixture(name:&str)->(PathBuf,FrameCache){
        let root=std::env::temp_dir().join(format!("spk-cache-{name}-{}-{}",std::process::id(),SERIAL.fetch_add(1,Ordering::Relaxed)));
        fs::create_dir_all(&root).unwrap();let cache=FrameCache{dir:root.join("frames")};(root,cache)
    }
    #[test]fn staged_writes_cannot_resurrect_after_clear_reconfigure_or_move(){
        let _serial=CACHE_TEST_LOCK.lock().unwrap();
        let(root,cache)=fixture("epoch");cache.configure(10000).unwrap();
        let metadata=json!({"image":{"width":2,"height":2,"format":"rgba8","colorSpace":"sRGB"}});
        let key=digest(b"clear");
        assert!(!cache.store_staged(&key,&metadata,&[1;16],||cache.clear().unwrap()).unwrap());
        assert!(cache.load(&key).unwrap().is_none());
        let key=digest(b"configure");
        assert!(!cache.store_staged(&key,&metadata,&[2;16],||cache.configure(10000).unwrap()).unwrap());
        assert!(cache.load(&key).unwrap().is_none());
        let key=digest(b"move");
        assert!(!cache.store_staged(&key,&metadata,&[3;16],||cache.relocate(Some(&root)).unwrap()).unwrap());
        assert!(cache.load(&key).unwrap().is_none());
        assert!(cache.store(&key,&metadata,&[4;16]).unwrap());
        assert_eq!(cache.load(&key).unwrap().unwrap().1,vec![4;16]);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]fn reads_miss_when_maintenance_is_busy_instead_of_waiting_for_it(){
        let _serial=CACHE_TEST_LOCK.lock().unwrap();
        let(root,cache)=fixture("busy");let metadata=json!({"image":{"width":2,"height":2,"format":"rgba8","colorSpace":"sRGB"}});
        let key=digest(b"picture");assert!(cache.store(&key,&metadata,&[1;16]).unwrap());
        {let _held=IO.lock().unwrap();assert!(cache.load(&key).unwrap().is_none());}
        assert!(cache.load(&key).unwrap().is_some());fs::remove_dir_all(root).unwrap();
    }
    #[test]fn family_eviction_uses_one_index_scan_and_keeps_recent_versions(){
        let _serial=CACHE_TEST_LOCK.lock().unwrap();
        let(root,cache)=fixture("index");let metadata=json!({"image":{"width":2,"height":2,"format":"rgba8","colorSpace":"sRGB"},"family":"photo"});
        for i in 0..8{assert!(cache.store(&digest(&[i]),&metadata,&[i;16]).unwrap());}
        let scans=ROOTS.lock().unwrap().get(&cache.dir).unwrap().scans;
        assert_eq!(scans,1,"writing each new picture must not re-open every cache header");
        assert_eq!(cache.status().unwrap()["entries"],2);
        assert!(cache.load(&digest(&[0])).unwrap().is_none());
        assert!(cache.load(&digest(&[6])).unwrap().is_some());
        assert!(cache.load(&digest(&[7])).unwrap().is_some());fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn disconnected_cache_keeps_the_path_and_limit_and_rescans_on_reconnect() {
        let _serial = CACHE_TEST_LOCK.lock().unwrap();
        let (root, cache) = fixture("removable");
        cache.configure(12345).unwrap();
        cache.relocate(Some(&root)).unwrap();
        let target = cache.location().unwrap();
        let key = digest(b"photo");
        let metadata = json!({"image":{"width":2,"height":2,"format":"rgba8","colorSpace":"sRGB"}});
        assert!(cache.store(&key, &metadata, &[1;16]).unwrap());
        assert_eq!(cache.status().unwrap()["entries"], 1);
        let offline = root.join("unmounted");
        fs::rename(&target, &offline).unwrap();
        let status = cache.status().unwrap();
        assert_eq!(status["available"], false);
        assert_eq!(status["cap_bytes"], 12345);
        assert_eq!(status["path"], json!(target));
        assert!(cache.store(&key, &metadata, &[2;16]).is_err());
        assert!(!target.exists());
        assert!(!cache.dir.join(format!("{key}.spfc")).exists());
        fs::remove_file(offline.join(format!("{key}.spfc"))).unwrap();
        fs::rename(offline, &target).unwrap();
        let status = cache.status().unwrap();
        assert_eq!(status["available"], true);
        assert_eq!(status["entries"], 0);
        assert!(cache.store(&key, &metadata, &[3;16]).unwrap());
        assert_eq!(cache.load(&key).unwrap().unwrap().1, vec![3;16]);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]fn relocation_retains_limit_and_never_moves_or_deletes_unrelated_files(){
        let _serial=CACHE_TEST_LOCK.lock().unwrap();
        let root=std::env::temp_dir().join(format!("spk-cache-location-{}-{}",std::process::id(),SERIAL.fetch_add(1,Ordering::Relaxed)));fs::create_dir_all(&root).unwrap();
        let cache=FrameCache{dir:root.join("default")};assert_eq!(cache.status().unwrap()["cap_bytes"],DEFAULT_CAP);
        cache.configure(10000).unwrap();fs::write(cache.dir.join("photo.raw"),b"keep").unwrap();
        let metadata=json!({"image":{"width":2,"height":2,"format":"rgba8","colorSpace":"sRGB"},"family":"photo"});
        for i in 0..5{cache.store(&digest(&[i]),&metadata,&[i;16]).unwrap();}
        assert_eq!(cache.status().unwrap()["entries"],2);
        cache.relocate(Some(&root)).unwrap();let target=root.join("Spektra-Studio-Cache").join("Frames-v1");
        assert_eq!(cache.status().unwrap()["path"],json!(target));assert_eq!(cache.cap(),10000);
        assert_eq!(fs::read(cache.dir.join("photo.raw")).unwrap(),b"keep");
        assert!(!cache.dir.join(format!("{}.spfc",digest(&[4]))).exists());
        cache.store(&digest(&[7]),&metadata,&[7;16]).unwrap();assert!(cache.load(&digest(&[7])).unwrap().is_some());
        let reopened=FrameCache{dir:cache.dir.clone()};assert_eq!(reopened.location().unwrap(),target);
        assert!(reopened.relocate(Some(&target)).is_err());assert!(reopened.relocate(Some(Path::new("relative"))).is_err());
        fs::remove_file(target.join(".spektra-cache")).unwrap();assert!(reopened.status().is_err());
        reopened.relocate(None).unwrap();assert_eq!(reopened.location().unwrap(),cache.dir);assert_eq!(reopened.cap(),10000);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]fn fingerprint_follows_code_not_install_folder_and_includes_decoder_module(){
        let _serial=CACHE_TEST_LOCK.lock().unwrap();
        let root=std::env::temp_dir().join(format!("spk-cache-fingerprint-{}-{}",std::process::id(),SERIAL.fetch_add(1,Ordering::Relaxed)));
        for folder in ["a","b"]{let d=root.join(folder);fs::create_dir_all(d.join("engine")).unwrap();fs::write(d.join("host.exe"),b"host").unwrap();fs::write(d.join("engine/data.bin"),b"data").unwrap();fs::write(d.join("spektralab-raw-candidate.dll"),b"decoder").unwrap();}
        let fingerprint=|name:&str|{let d=root.join(name);engine_fingerprint(&d.join("host.exe"),&d.join("engine")).unwrap()};
        assert_eq!(fingerprint("a"),fingerprint("b"));fs::write(root.join("b/spektralab-raw-candidate.dll"),b"new decoder").unwrap();assert_ne!(fingerprint("a"),fingerprint("b"));
        fs::write(root.join("b/spektralab-raw-candidate.dll"),b"decoder").unwrap();fs::write(root.join("b/engine/data.bin"),b"new profile").unwrap();assert_ne!(fingerprint("a"),fingerprint("b"));
        fs::remove_dir_all(root).unwrap();
    }
    #[test]fn persistence_eviction_corruption_and_source_identity(){
        let _serial=CACHE_TEST_LOCK.lock().unwrap();
        let root=std::env::temp_dir().join(format!("spk-cache-test-{}-{}",std::process::id(),SERIAL.fetch_add(1,Ordering::Relaxed)));
        fs::create_dir_all(&root).unwrap();let cache=FrameCache{dir:root.join("cache")};
        let source=root.join("source.raw");fs::write(&source,b"source").unwrap();
        let d=json!({"kind":"print","sources":[source],"configuration":{"film":"a","display":"srgb"}});
        let a=key(&d,"engine-a").unwrap();assert_ne!(a,key(&d,"engine-b").unwrap());
        let metadata=json!({"image":{"width":2,"height":2,"format":"rgba16","colorSpace":"sRGB"},"geometry":{"rotation":0}});
        assert!(cache.store(&a,&metadata,&[17;32]).unwrap());
        let reopened=FrameCache{dir:cache.dir.clone()};assert_eq!(reopened.load(&a).unwrap().unwrap(),(metadata.clone(),vec![17;32]));
        fs::write(cache.dir.join("unrelated.txt"),b"keep").unwrap();
        fs::write(&source,b"source changed").unwrap();assert_ne!(a,key(&d,"engine-a").unwrap());
        fs::write(cache.dir.join(format!("{a}.spfc")),b"SPFC\xff\xff\xff\xff\xff\xff\xff\xff").unwrap();
        assert!(cache.load(&a).unwrap().is_none());assert!(!cache.dir.join(format!("{a}.spfc")).exists());
        cache.configure(600).unwrap();
        for i in 0..8{let k=digest(&[i]);cache.store(&k,&metadata,&[i;32]).unwrap();}
        assert!(cache.status().unwrap()["bytes"].as_u64().unwrap()<=600);
        cache.clear().unwrap();assert_eq!(cache.status().unwrap()["entries"],0);
        assert_eq!(fs::read(cache.dir.join("unrelated.txt")).unwrap(),b"keep");
        cache.configure(0).unwrap();assert!(!cache.store(&a,&metadata,&[1;32]).unwrap());
        assert!(cache.load("../escape").is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
