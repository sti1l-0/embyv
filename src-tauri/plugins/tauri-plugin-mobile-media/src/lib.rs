use serde::{Deserialize, Serialize};
use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime,
};

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_mobile_media);

#[cfg(target_os = "android")]
const PLUGIN_IDENTIFIER: &str = "com.embyv.mobilemedia";

#[derive(Debug, Serialize, Deserialize)]
pub struct ValuePayload {
    pub value: f32,
}

#[cfg(mobile)]
pub struct MobileMedia<R: Runtime>(tauri::plugin::PluginHandle<R>);

#[cfg(not(mobile))]
pub struct MobileMedia<R: Runtime>(std::marker::PhantomData<fn() -> R>);

impl<R: Runtime> MobileMedia<R> {
    pub fn get_brightness(&self) -> Result<f32, String> {
        #[cfg(mobile)]
        {
            self.0
                .run_mobile_plugin::<ValuePayload>("getBrightness", ())
                .map(|r| r.value)
                .map_err(|e| e.to_string())
        }
        #[cfg(not(mobile))]
        {
            Ok(1.0)
        }
    }

    pub fn set_brightness(&self, value: f32) -> Result<f32, String> {
        let clamped = value.clamp(0.05, 1.0);
        #[cfg(mobile)]
        {
            self.0
                .run_mobile_plugin::<ValuePayload>("setBrightness", ValuePayload { value: clamped })
                .map(|r| r.value)
                .map_err(|e| e.to_string())
        }
        #[cfg(not(mobile))]
        {
            Ok(clamped)
        }
    }

    pub fn get_volume(&self) -> Result<f32, String> {
        #[cfg(mobile)]
        {
            self.0
                .run_mobile_plugin::<ValuePayload>("getVolume", ())
                .map(|r| r.value)
                .map_err(|e| e.to_string())
        }
        #[cfg(not(mobile))]
        {
            Ok(1.0)
        }
    }

    pub fn set_volume(&self, value: f32) -> Result<f32, String> {
        let clamped = value.clamp(0.0, 1.0);
        #[cfg(mobile)]
        {
            self.0
                .run_mobile_plugin::<ValuePayload>("setVolume", ValuePayload { value: clamped })
                .map(|r| r.value)
                .map_err(|e| e.to_string())
        }
        #[cfg(not(mobile))]
        {
            Ok(clamped)
        }
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("mobile-media")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let handle = api.register_android_plugin(PLUGIN_IDENTIFIER, "MobileMediaPlugin")?;
            #[cfg(target_os = "ios")]
            let handle = api.register_ios_plugin(init_plugin_mobile_media)?;

            #[cfg(mobile)]
            app.manage(MobileMedia(handle));
            #[cfg(not(mobile))]
            {
                let _ = api;
                app.manage(MobileMedia::<R>(std::marker::PhantomData));
            }
            Ok(())
        })
        .build()
}
