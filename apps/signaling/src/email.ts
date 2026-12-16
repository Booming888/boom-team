import type { Env } from "./env.js";

export interface EmailDeliveryResult {
  delivered: boolean;
  provider: "resend" | "preview";
}

/**
 * Production transactional email delivery using Resend HTTP API.
 * Falls back cleanly to a development console log + preview mode when
 * RESEND_API_KEY is not configured.
 */
export async function sendVerificationOtpEmail(
  env: Env,
  toEmail: string,
  code: string,
  lang: string
): Promise<EmailDeliveryResult> {
  if (!env.RESEND_API_KEY) {
    console.info(
      `[BOOM TEAM OTP DEV FALLBACK] email=${toEmail} code=${code} (configure RESEND_API_KEY to deliver real email)`
    );
    return { delivered: false, provider: "preview" };
  }

  const fromEmail =
    env.EMAIL_FROM || env.RESEND_FROM_EMAIL || "BOOM TEAM <onboarding@resend.dev>";

  const subject =
    lang === "zh-CN"
      ? `【BOOM TEAM】您的 6 位邮箱验证码：${code}`
      : lang === "zh-TW"
        ? `【BOOM TEAM】您的 6 位信箱驗證碼：${code}`
        : `Your BOOM TEAM 6-digit verification code: ${code}`;

  const heading =
    lang === "zh-CN"
      ? "验证您的公司管理员邮箱"
      : lang === "zh-TW"
        ? "驗證您的公司管理員信箱"
        : "Verify your Company Admin Email";

  const bodyNote =
    lang === "zh-CN"
      ? "请输入以下 6 位安全验证码以完成 BOOM TEAM 公司账号创建并开启 7 天免费试用（10 分钟内有效）："
      : lang === "zh-TW"
        ? "請輸入以下 6 位安全驗證碼以完成 BOOM TEAM 公司帳號建立並開啟 7 天免費試用（10 分鐘內有效）："
        : "Enter this 6-digit verification code to finish setting up your BOOM TEAM workspace and activate your 7-day free trial (expires in 10 minutes):";

  const formattedCode = `${code.slice(0, 3)} ${code.slice(3)}`;

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:0 auto;padding:28px;border:1px solid #e5e7eb;border-radius:16px;background:#ffffff;">
      <div style="font-weight:900;font-size:16px;color:#09090b;letter-spacing:-0.02em;">
        BOOM TEAM <span style="color:#ff6600;">by BOOM TECH</span>
      </div>
      <h2 style="font-size:19px;color:#09090b;margin:18px 0 8px;">${heading}</h2>
      <p style="font-size:13px;color:#52525b;line-height:1.6;margin:0 0 18px;">${bodyNote}</p>
      <div style="margin:20px 0;padding:18px;text-align:center;background:#09090b;color:#ff6600;font-size:32px;font-weight:900;letter-spacing:8px;border-radius:12px;font-family:'JetBrains Mono',monospace;">
        ${formattedCode}
      </div>
      <p style="font-size:11px;color:#71717a;margin-top:16px;">
        If you did not request this code, you can safely ignore this email. Never share verification codes with anyone.
      </p>
    </div>
  `;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        subject,
        html,
      }),
    });
    return { delivered: res.ok, provider: "resend" };
  } catch {
    return { delivered: false, provider: "resend" };
  }
}
