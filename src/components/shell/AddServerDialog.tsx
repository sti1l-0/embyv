import React, { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Eye, EyeOff, Loader2, Wifi, X } from "lucide-react";
import { embyApi } from "@/services";
import { useAppStore } from "@/stores/AppStore";
import { cn } from "@/lib/format";
import type { ServerProtocol } from "@/types";
import { EmbyBrandIcon } from "./EmbyBrandIcon";

/**
 * Add Emby Server Modal (`38_add_server_dialog.png` — 496px modal, stadium 9999px capsule inputs)
 */
export const AddServerDialog: React.FC = () => {
  const { isAddServerOpen, setAddServerOpen, setActiveServerState, settings } = useAppStore();

  const [protocol, setProtocol] = useState<ServerProtocol>("emby");
  const [displayName, setDisplayName] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("");
  const [basePath, setBasePath] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [pinging, setPinging] = useState(false);
  const [pingResult, setPingResult] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const submitSeqRef = useRef(0);
  const pingSeqRef = useRef(0);

  const handleCloseDialog = useCallback(() => {
    submitSeqRef.current += 1;
    pingSeqRef.current += 1;
    setSubmitting(false);
    setPinging(false);
    setAddServerOpen(false);
  }, [setAddServerOpen]);

  useEffect(() => {
    if (isAddServerOpen) {
      setErrorMsg(null);
      setPingResult(null);
      setSubmitting(false);
      setPinging(false);
    }
  }, [isAddServerOpen]);

  useEffect(() => {
    if (!isAddServerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleCloseDialog();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isAddServerOpen, handleCloseDialog]);

  if (!isAddServerOpen) return null;

  const composeServerUrlForPing = (): string => {
    let trimmedHost = host.trim();
    if (!trimmedHost) return "";
    if (!/^https?:\/\//i.test(trimmedHost)) {
      trimmedHost = `http://${trimmedHost}`;
    }
    try {
      const url = new URL(trimmedHost);
      if (port.trim() && !url.port) {
        url.port = port.trim();
      }
      if (basePath.trim()) {
        const cleanBase = basePath.trim().startsWith("/")
          ? basePath.trim()
          : `/${basePath.trim()}`;
        url.pathname = cleanBase;
      }
      return url.toString().replace(/\/+$/, "");
    } catch {
      return trimmedHost;
    }
  };

  const handlePing = async () => {
    const targetUrl = composeServerUrlForPing();
    if (!targetUrl) {
      setErrorMsg("请先输入 Emby 服务器地址");
      return;
    }
    const seq = ++pingSeqRef.current;
    setErrorMsg(null);
    setPingResult(null);
    setPinging(true);
    try {
      const info = await embyApi.pingServer(targetUrl, settings.network.ignoreSsl);
      if (pingSeqRef.current !== seq) return;
      setPingResult(`${info.serverName} (v${info.version})`);
      if (!displayName.trim() && info.serverName) {
        setDisplayName(info.serverName);
      }
    } catch (err) {
      if (pingSeqRef.current !== seq) return;
      const message =
        typeof err === "object" && err !== null && "message" in err
          ? String((err as { message: unknown }).message)
          : String(err);
      setErrorMsg(message || "无法连接到该服务器，请检查地址或端口");
    } finally {
      if (pingSeqRef.current === seq) {
        setPinging(false);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!host.trim()) {
      setErrorMsg("请输入服务器地址");
      return;
    }
    if (!username.trim()) {
      setErrorMsg("请输入用户名");
      return;
    }

    const seq = ++submitSeqRef.current;
    setErrorMsg(null);
    setSubmitting(true);

    try {
      const trimmedHost = host.trim();
      const parsedPort = port.trim() ? Number(port.trim()) : null;
      const useHttps = /^https:\/\//i.test(trimmedHost) || parsedPort === 8920 || parsedPort === 443;

      const account = await embyApi.login({
        protocol,
        displayName: displayName.trim() || undefined,
        host: trimmedHost,
        port: parsedPort !== null && Number.isFinite(parsedPort) ? parsedPort : null,
        basePath: basePath.trim() || undefined,
        useHttps,
        username: username.trim(),
        password,
        ignoreSsl: settings.network.ignoreSsl,
      });

      if (submitSeqRef.current !== seq) return;
      setActiveServerState(account);
      setPassword("");
      setAddServerOpen(false);
    } catch (err) {
      if (submitSeqRef.current !== seq) return;
      const message =
        typeof err === "object" && err !== null && "message" in err
          ? String((err as { message: unknown }).message)
          : String(err);
      setErrorMsg(message || "登录失败，请检查服务器地址、端口及账号密码");
    } finally {
      if (submitSeqRef.current === seq) {
        setSubmitting(false);
      }
    }
  };

  const capsuleInputCls =
    "h-[40px] w-full rounded-full bg-[#22272E] px-4 text-[13px] text-[#F5F7FA] placeholder:text-white/40 border border-white/[0.12] outline-none transition focus:border-white/[0.48] focus:bg-[#262C34]";

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          handleCloseDialog();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] px-4"
    >
      <div className="w-[496px] max-w-full rounded-[20px] border border-white/[0.12] bg-[#161B22] px-[26px] py-[24px] shadow-[0_24px_64px_rgba(0,0,0,0.65)]">
        {/* Modal Header */}
        <div className="flex items-center justify-between">
          <h2 className="text-[18px] font-bold tracking-tight text-[#F5F7FA]">添加服务器</h2>
          <button
            type="button"
            onClick={handleCloseDialog}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.12] bg-[#22272E] text-white/75 hover:bg-[#2C333C] hover:text-white transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 3 Protocol Capsules (`38_add_server_dialog.png` — MVP Emby Primary) */}
        <div className="mt-[18px] grid grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => setProtocol("emby")}
            className={cn(
              "flex h-[40px] items-center justify-center gap-2 rounded-full text-[13.5px] font-semibold transition",
              protocol === "emby"
                ? "bg-[#FFFFFF] text-[#0E1318] shadow-sm"
                : "border border-white/[0.12] bg-[#22272E] text-white/80 hover:border-white/25",
            )}
          >
            <EmbyBrandIcon size="sm" />
            <span>Emby</span>
          </button>

          <button
            type="button"
            onClick={() => setProtocol("jellyfin")}
            title="Jellyfin 兼容协议"
            className={cn(
              "flex h-[40px] items-center justify-center gap-2 rounded-full text-[13.5px] font-medium transition",
              protocol === "jellyfin"
                ? "bg-[#FFFFFF] text-[#0E1318] font-semibold"
                : "border border-white/[0.12] bg-[#22272E] text-white/75 hover:border-white/25",
            )}
          >
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-gradient-to-tr from-[#AA5CC3] to-[#00A4DC] text-[9px] font-bold text-white">
              ▲
            </span>
            <span>Jellyfin</span>
          </button>

          <button
            type="button"
            disabled
            title="MVP 版本优先支持 Emby"
            className="flex h-[40px] cursor-not-allowed items-center justify-center gap-2 rounded-full border border-white/[0.08] bg-[#22272E]/60 text-[13px] text-white/40"
          >
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-[4px] bg-[#2B7FFF]/60 text-[9px] font-bold text-white">
              fn
            </span>
            <span>飞牛影视</span>
          </button>
        </div>

        {/* Stadium Input Form */}
        <form onSubmit={(e) => void handleSubmit(e)} className="mt-[18px] flex flex-col gap-3.5">
          {/* Display Name */}
          <div>
            <label className="mb-1.5 block text-[12px] text-white/75">显示名称</label>
            <input
              type="text"
              placeholder="选填（自动获取）"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className={capsuleInputCls}
            />
          </div>

          {/* Server Host / URL + Live Ping */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-[12px] text-white/75">服务器地址</label>
              <button
                type="button"
                disabled={pinging || !host.trim()}
                onClick={() => void handlePing()}
                className="inline-flex items-center gap-1 text-[11.5px] text-white/60 hover:text-white disabled:opacity-40 transition"
              >
                {pinging ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Wifi className="h-3 w-3" />
                )}
                <span>测试连通</span>
              </button>
            </div>
            <input
              type="text"
              required
              autoFocus
              placeholder="例：https://emby.hills.com 或 http://192.168.1.10"
              value={host}
              onChange={(e) => {
                setHost(e.target.value);
                setPingResult(null);
              }}
              className={capsuleInputCls}
            />
          </div>

          {/* 2-Column Port & Path (`38_add_server_dialog.png`) */}
          <div className="grid grid-cols-[148px_1fr] gap-3">
            <div>
              <label className="mb-1.5 block text-[12px] text-white/75">端口</label>
              <input
                type="text"
                inputMode="numeric"
                placeholder="选填 (如 8096)"
                value={port}
                onChange={(e) => setPort(e.target.value.replace(/[^\d]/g, ""))}
                className={capsuleInputCls}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[12px] text-white/75">路径</label>
              <input
                type="text"
                placeholder="选填"
                value={basePath}
                onChange={(e) => setBasePath(e.target.value)}
                className={capsuleInputCls}
              />
            </div>
          </div>

          {/* Username */}
          <div>
            <label className="mb-1.5 block text-[12px] text-white/75">用户名</label>
            <input
              type="text"
              required
              placeholder="必填"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className={capsuleInputCls}
            />
          </div>

          {/* Password with Eye Toggle */}
          <div>
            <label className="mb-1.5 block text-[12px] text-white/75">密码</label>
            <div className="relative flex items-center">
              <input
                type={showPassword ? "text" : "password"}
                placeholder="选填"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={cn(capsuleInputCls, "pr-11")}
              />
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowPassword((prev) => !prev)}
                title={showPassword ? "隐藏密码" : "显示密码"}
                className="absolute right-3 flex h-7 w-7 items-center justify-center rounded-full text-white/60 hover:bg-white/[0.08] hover:text-white transition"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {/* Live Ping / Error Feedback */}
          {pingResult && !errorMsg && (
            <div className="flex items-center gap-2 rounded-full border border-[#52B54B]/35 bg-[#52B54B]/12 px-4 py-2 text-xs text-[#7EE276]">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">服务器在线：{pingResult}</span>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-[12px] border border-[#FF5A5F]/30 bg-[#FF5A5F]/15 px-4 py-2.5 text-xs leading-relaxed text-[#FF7A7E]">
              {errorMsg}
            </div>
          )}

          {/* Footer Buttons */}
          <div className="mt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={handleCloseDialog}
              className="h-[38px] min-w-[88px] rounded-full border border-white/[0.12] bg-[#22272E] px-5 text-[13.5px] font-medium text-[#F5F7FA] hover:bg-[#2C333C] transition"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-[38px] min-w-[88px] items-center justify-center gap-2 rounded-full bg-[#F5F7FA] px-6 text-[13.5px] font-semibold text-[#0E1318] hover:bg-white disabled:opacity-60 transition"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0E1318]" />}
              <span>{submitting ? "登录中" : "登录"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
