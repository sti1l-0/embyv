-- ============================================================================
-- emby_client_hook.lua
-- 默认轻量桥接脚本：用于记录媒体加载日志并响应主程序 JSON IPC 自定义消息，
-- 同时验证 portable_config/scripts/ 自动加载管线工作正常。
-- 用户可在此同级目录下放入音频增强、动态帧率切换、着色器自动规则等第三方脚本。
-- ============================================================================

local msg = require("mp.msg")

mp.register_event("file-loaded", function()
    local title = mp.get_property("media-title", "unknown")
    msg.info("[emby-client] media loaded: " .. title)
end)

mp.register_script_message("emby-ping", function(token)
    msg.info("[emby-client] ipc ping received: " .. tostring(token))
end)
