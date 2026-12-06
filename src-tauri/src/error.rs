use serde::{ser::SerializeStruct, Serialize, Serializer};
use thiserror::Error;

pub type AppResult<T> = Result<T, AppError>;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("{0}")]
    Config(String),

    #[error("{0}")]
    AuthRequired(String),

    #[error("{0}")]
    EmbyApi(String),

    #[error("网络请求失败: {0}")]
    Network(#[from] reqwest::Error),

    #[error("{0}")]
    MpvNotFound(String),

    #[error("{0}")]
    MpvIpc(String),

    #[error("{0}")]
    InvalidInput(String),

    #[error("{0}")]
    NotImplemented(String),

    #[error("IO 错误: {0}")]
    Io(#[from] std::io::Error),

    #[error("JSON 解析错误: {0}")]
    Json(#[from] serde_json::Error),

    #[error("{0}")]
    Internal(String),
}

impl AppError {
    pub fn code(&self) -> &'static str {
        match self {
            AppError::Config(_) => "CONFIG_ERROR",
            AppError::AuthRequired(_) => "AUTH_REQUIRED",
            AppError::EmbyApi(_) => "EMBY_API_ERROR",
            AppError::Network(_) => "NETWORK_ERROR",
            AppError::MpvNotFound(_) => "MPV_NOT_FOUND",
            AppError::MpvIpc(_) => "MPV_IPC_ERROR",
            AppError::InvalidInput(_) => "INVALID_INPUT",
            AppError::NotImplemented(_) => "NOT_IMPLEMENTED",
            AppError::Io(_) => "IO_ERROR",
            AppError::Json(_) => "JSON_ERROR",
            AppError::Internal(_) => "INTERNAL_ERROR",
        }
    }
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        let mut state = serializer.serialize_struct("AppIpcError", 2)?;
        state.serialize_field("code", self.code())?;
        state.serialize_field("message", &self.to_string())?;
        state.end()
    }
}
