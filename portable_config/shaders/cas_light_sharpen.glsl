// ============================================================================
// cas_light_sharpen.glsl — 内置轻量自适应锐化示例着色器
// 用于在未放入第三方 Anime4K 着色器包前验证 GLSL 着色器管线；
// 请将 Anime4K_*.glsl 文件直接复制到本目录 (portable_config/shaders/)。
// ============================================================================

//!HOOK MAIN
//!BIND HOOKED
//!DESC Light Adaptive Sharpen (Sample)

vec4 hook() {
    vec2 pt = HOOKED_pt;
    vec4 c  = HOOKED_tex(HOOKED_pos);
    vec4 n  = HOOKED_tex(HOOKED_pos + vec2(0.0, -pt.y));
    vec4 s  = HOOKED_tex(HOOKED_pos + vec2(0.0,  pt.y));
    vec4 w  = HOOKED_tex(HOOKED_pos + vec2(-pt.x, 0.0));
    vec4 e  = HOOKED_tex(HOOKED_pos + vec2( pt.x, 0.0));
    vec4 avg = 0.25 * (n + s + w + e);
    vec4 diff = c - avg;
    return clamp(c + diff * 0.25, 0.0, 1.0);
}
