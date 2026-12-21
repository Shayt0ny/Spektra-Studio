//! Recover only device-memory failures. A CPU retry uses a complete frozen
//! file/proof request, never the expired GPU session or a reduced image size.
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

pub fn device_memory_failure(method: &str, header: &Value) -> Option<String> {
    if !matches!(
        method,
        "open"
            | "open_pair"
            | "update_pair"
            | "redecode"
            | "set_params"
            | "solve"
            | "render"
            | "render_view"
            | "render_source"
            | "render_style_preview"
            | "scene_latitude"
            | "export_frame"
            | "render_proof"
            | "export_cineon"
    ) || header["ok"] != false
    {
        return None;
    }
    let message = header["error"]["message"].as_str()?;
    let text = message.to_ascii_lowercase();
    if text.contains("gpu memory budget exhausted")
        || (text.contains("vulkan")
            && (text.contains("vk_error_out_of_device_memory") || text.contains("vkresult -2")))
    {
        Some(message.to_owned())
    } else {
        None
    }
}
pub fn private_cpu_snapshot(method: &str, params: &Value) -> Option<Value> {
    if !crate::render_device::is_export(method)
        || params["source_path"].as_str().map_or(true, str::is_empty)
        || !params["params"].is_object()
    {
        return None;
    }
    let mut snapshot = params.clone();
    let object = snapshot.as_object_mut()?;
    object.remove("session");
    if method == "export_cineon" || object.get("format").and_then(Value::as_str) == Some("di") {
        object.remove("output_processor");
    } else {
        object.insert("output_processor".into(), json!("cpu"));
    }
    Some(snapshot)
}

#[derive(Default)]
struct Job {
    cancelled: bool,
    private_cpu: bool,
}
#[derive(Clone, Default)]
pub struct RecoveryJobs(Arc<Mutex<HashMap<String, Job>>>);
pub struct Ticket {
    jobs: RecoveryJobs,
    id: String,
}
impl Drop for Ticket {
    fn drop(&mut self) {
        self.jobs.0.lock().unwrap().remove(&self.id);
    }
}
impl RecoveryJobs {
    pub fn track(&self, method: &str, params: &Value) -> Result<Option<Ticket>, String> {
        if !crate::render_device::is_export(method) {
            return Ok(None);
        }
        let Some(id) = params["progress_id"].as_str().filter(|s| !s.is_empty()) else {
            return Ok(None);
        };
        let mut jobs = self.0.lock().unwrap();
        if jobs.contains_key(id) {
            return Err("An export with this progress ID is already running".into());
        }
        jobs.insert(id.into(), Job::default());
        Ok(Some(Ticket {
            jobs: self.clone(),
            id: id.into(),
        }))
    }
    // Called before waiting for startup so Cancel during a transition is kept.
    pub fn cancel(&self, params: &mut Value) {
        let Some(id) = params["progress_id"].as_str() else {
            return;
        };
        let mut jobs = self.0.lock().unwrap();
        if let Some(job) = jobs.get_mut(id) {
            job.cancelled = true;
            if job.private_cpu {
                params["session"] = json!("");
            }
        }
    }
    pub fn begin_cpu(&self, params: &Value) -> bool {
        let Some(id) = params["progress_id"].as_str() else {
            return true;
        };
        let mut jobs = self.0.lock().unwrap();
        let Some(job) = jobs.get_mut(id) else {
            return true;
        };
        job.private_cpu = true;
        !job.cancelled
    }
    pub fn cancelled(&self, params: &Value) -> bool {
        params["progress_id"]
            .as_str()
            .and_then(|id| self.0.lock().unwrap().get(id).map(|j| j.cancelled))
            .unwrap_or(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn allocation_failure_is_not_a_cancel_decode_error_or_system_ram_shortage() {
        for message in [
            "render: Vulkan buffer memory failed (VkResult -2)",
            "GPU memory budget exhausted: requested 373 MiB",
        ] {
            assert!(device_memory_failure(
                "render_view",
                &json!({"ok":false,"error":{"message":message}})
            )
            .is_some());
        }
        for message in [
            "operation cancelled",
            "Insufficient system commit budget for Vulkan allocation",
            "Vulkan buffer memory failed (VkResult -1)",
            "unsupported film",
            "Vulkan device lost (VkResult -4)",
        ] {
            assert!(device_memory_failure(
                "export_frame",
                &json!({"ok":false,"error":{"message":message}})
            )
            .is_none());
        }
        assert!(device_memory_failure(
            "write_recipe",
            &json!({"ok":false,"error":{"message":"Vulkan (VkResult -2)"}})
        )
        .is_none());
    }
    #[test]
    fn retry_retains_original_resolution_decode_grade_and_collision_policy() {
        let original = json!({"session":"gpu-s1","source_path":"C:/owned/photo.ARW","params":{"film_stock":"kodak_portra_400"},"decode":{"white_balance":{"mode":"custom","temperature_k":4200}},"geometry":{"quarterTurns":1},"adjustments":{"exposure":0.3},"long_edge":0,"quality":100,"format":"jpeg","color_space":"display-p3","path":"C:/owned/out.jpg","overwrite":false,"stochastic_seed":31,"output_processor":"gpu"});
        let mut expected = original.clone();
        expected.as_object_mut().unwrap().remove("session");
        expected["output_processor"] = json!("cpu");
        assert_eq!(
            private_cpu_snapshot("export_frame", &original),
            Some(expected)
        );
        assert_eq!(original["session"], "gpu-s1");
        assert!(private_cpu_snapshot("export_frame", &json!({"session":"s1"})).is_none());
        let cineon = private_cpu_snapshot("export_cineon", &original).unwrap();
        assert!(cineon.get("output_processor").is_none());
    }
    #[test]
    fn cancellation_survives_startup_and_remaps_only_the_retried_job() {
        let jobs = RecoveryJobs::default();
        let params = json!({"progress_id":"export-1","session":"gpu-s1"});
        let ticket = jobs.track("export_frame", &params).unwrap().unwrap();
        assert!(jobs.track("export_frame", &params).is_err());
        let mut cancel = params.clone();
        jobs.cancel(&mut cancel);
        assert!(jobs.cancelled(&params));
        assert!(!jobs.begin_cpu(&params));
        jobs.cancel(&mut cancel);
        assert_eq!(cancel["session"], "");
        let mut other = json!({"progress_id":"another-job","session":"gpu-s1"});
        jobs.cancel(&mut other);
        assert_eq!(other["session"], "gpu-s1");
        drop(ticket);
        assert!(jobs.track("export_frame", &params).is_ok());
    }
}
