//! One selected native worker: GPU speed or the precise CPU reference path.
use std::path::{Path,PathBuf};
use serde::{Deserialize,Serialize};
use serde_json::Value;
#[derive(Debug,Clone,Copy,Default,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="lowercase")]
pub enum Acceleration { Off, #[default] On }
pub fn read(root:&Path)->Acceleration {
    let saved=std::fs::read(root.join("preview-acceleration.json")).ok().and_then(|v|serde_json::from_slice::<Value>(&v).ok());
    // Old Auto/Hybrid preferences become GPU in the two-choice launcher.
    if saved.as_ref().and_then(Value::as_str)==Some("off"){Acceleration::Off}else{Acceleration::On}
}
pub fn save(root:&Path,mode:Acceleration)->Result<(),String>{crate::files::write_atomic(&root.join("preview-acceleration.json"),&serde_json::to_vec(&mode).map_err(|e|e.to_string())?)}
pub fn cpu_renderer(program:&Path)->Option<PathBuf>{(cfg!(windows)&&program.is_file()).then(||program.to_path_buf())}
pub fn is_export(method:&str)->bool {matches!(method,"export_frame"|"export_cineon"|"render_proof")}
pub fn initialization_error(hello:&Value)->Option<String>{(hello["backend"]["available"]==false).then(||hello["backend"]["error"].as_str().unwrap_or("The renderer is unavailable").to_owned())}
pub fn selected_processor_error(hello:&Value,cpu:bool)->Option<String>{
    let backend=&hello["capabilities"]["backend"];
    if cpu {
        if backend["processing_device"]!="cpu"||backend["working_precision"]!="float64"||backend["render_core"]!="native-cpu-fp64"{
            return Some("The CPU renderer did not select the native double-precision pipeline".into());
        }
        if backend["experimental_features"].as_array().is_some_and(|a|a.iter().any(|v|v=="cpu_print_lut65")){
            return Some("The CPU renderer selected an experimental print approximation".into());
        }
    } else if backend["processing_device"]!="gpu" {
        return Some("No hardware GPU was selected; use the native CPU pipeline".into());
    }
    None
}
pub fn configure_environment(cmd:&mut std::process::Command,cpu:bool){
    cmd.env("SPEKTRAFILM_GPU_OUTPUT",if cpu{"0"}else{"1"});
    cmd.env_remove("SPEKTRAFILM_CPU_PRINT_LUT");
    cmd.env_remove("SPEKTRAFILM_CPU_DRIVER");
    if cpu {cmd.env("SPEKTRAFILM_NATIVE_CPU64","1");cmd.env_remove("SPEKTRAFILM_VULKAN_DEVICE");}
    else {cmd.env_remove("SPEKTRAFILM_NATIVE_CPU64");}
}
pub fn cpu_arguments(args:&mut Vec<String>){
    let old=std::mem::take(args);let mut iter=old.into_iter();
    while let Some(arg)=iter.next(){if arg=="--device"||arg=="--cpu-driver"{iter.next();}else if arg!="--cpu"{args.push(arg);}}
    args.push("--cpu".into());
}
pub fn export_snapshot(params:Value)->Result<Value,String>{
    if params.get("source_path").and_then(Value::as_str).map_or(true,|p|p.is_empty()){return Err("Export requires the frozen source_path snapshot".into());}Ok(params)
}
#[cfg(test)]mod tests{
    use super::*;use serde_json::json;
    #[test]fn only_gpu_and_cpu_are_launch_choices(){
        assert_eq!(serde_json::from_str::<Acceleration>("\"off\"").unwrap(),Acceleration::Off);assert_eq!(serde_json::from_str::<Acceleration>("\"on\"").unwrap(),Acceleration::On);
        for value in ["auto","hybrid","cuda"]{assert!(serde_json::from_str::<Acceleration>(&format!("\"{value}\"")).is_err());}
    }
    #[test]fn preferences_migrate_legacy_modes_and_retain_cpu(){
        let root=std::env::temp_dir().join(format!("spk-render-mode-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        std::fs::create_dir(&root).unwrap();assert_eq!(read(&root),Acceleration::On);
        for legacy in ["auto","hybrid","cuda"]{std::fs::write(root.join("preview-acceleration.json"),format!("\"{legacy}\"")).unwrap();assert_eq!(read(&root),Acceleration::On);}
        for mode in [Acceleration::Off,Acceleration::On]{save(&root,mode).unwrap();assert_eq!(read(&root),mode);}
        std::fs::remove_file(root.join("preview-acceleration.json")).unwrap();std::fs::remove_dir(root).unwrap();
    }
    #[test]fn selected_worker_keeps_frozen_source_and_session(){
        let original=json!({"session":"selected-s1","source_path":"C:/owned/chart.raw","params":{"film_stock":"kodak_portra_400"}});assert_eq!(export_snapshot(original.clone()).unwrap(),original);assert!(export_snapshot(json!({"session":"s1"})).is_err());
    }
    #[test]fn initialization_failure_and_cpu_arguments(){
        assert_eq!(initialization_error(&json!({"backend":{"available":false,"error":"no Vulkan device"}})),Some("no Vulkan device".into()));
        let mut args=vec!["--resources".into(),"owned engine".into(),"--device".into(),"999".into()];cpu_arguments(&mut args);assert_eq!(args,vec!["--resources","owned engine","--cpu"]);
    }
    #[test]fn selected_processor_requires_precise_cpu_or_hardware_gpu(){
        let mut hello=json!({"capabilities":{"backend":{"processing_device":"cpu","working_precision":"float64","render_core":"native-cpu-fp64","experimental_features":[]}}});
        assert!(selected_processor_error(&hello,true).is_none());
        assert!(selected_processor_error(&hello,false).is_some());
        hello["capabilities"]["backend"]["working_precision"]=json!("float32");
        assert!(selected_processor_error(&hello,true).is_some());
        hello["capabilities"]["backend"]["processing_device"]=json!("gpu");
        assert!(selected_processor_error(&hello,false).is_none());
        hello["capabilities"]["backend"]["processing_device"]=json!("cpu");
        hello["capabilities"]["backend"]["working_precision"]=json!("float64");
        hello["capabilities"]["backend"]["experimental_features"]=json!(["cpu_print_lut65"]);
        assert!(selected_processor_error(&hello,true).is_some());
    }
    #[test]fn renderer_environment_overrides_old_experiment_and_output_flags(){
        for cpu in [true,false]{
            let mut cmd=std::process::Command::new("owned-test-host");
            for (k,v) in [("SPEKTRAFILM_GPU_OUTPUT","1"),("SPEKTRAFILM_NATIVE_CPU64","1"),("SPEKTRAFILM_CPU_PRINT_LUT","65"),("SPEKTRAFILM_CPU_DRIVER","old-driver")]{cmd.env(k,v);}
            configure_environment(&mut cmd,cpu);
            let vars:std::collections::HashMap<_,_>=cmd.get_envs().map(|(k,v)|(k.to_string_lossy().to_string(),v.map(|s|s.to_string_lossy().to_string()))).collect();
            assert_eq!(vars["SPEKTRAFILM_GPU_OUTPUT"].as_deref(),Some(if cpu{"0"}else{"1"}));
            assert_eq!(vars["SPEKTRAFILM_NATIVE_CPU64"].as_deref(),if cpu{Some("1")}else{None});
            assert_eq!(vars["SPEKTRAFILM_CPU_PRINT_LUT"],None);
            assert_eq!(vars["SPEKTRAFILM_CPU_DRIVER"],None);
        }
    }
}
