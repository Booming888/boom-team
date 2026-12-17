import type { Env } from "./env.js";

export interface EmailDeliveryResult {
  delivered: boolean;
  provider: "resend" | "preview";
}

interface LocalizedOtpCopy {
  subject: (code: string) => string;
  heading: string;
  bodyNote: string;
  footerNote: string;
}

const OTP_EMAIL_COPY: Record<string, LocalizedOtpCopy> = {
  en: {
    subject: (c) => `Your BOOM TEAM 6-digit verification code: ${c}`,
    heading: "Verify your Company Admin Email",
    bodyNote:
      "Enter this 6-digit verification code to finish setting up your BOOM TEAM workspace and activate your 7-day free trial (expires in 10 minutes):",
    footerNote:
      "If you did not request this code, you can safely ignore this email. Never share verification codes with anyone.",
  },
  "zh-CN": {
    subject: (c) => `【BOOM TEAM】您的 6 位邮箱验证码：${c}`,
    heading: "验证您的公司管理员邮箱",
    bodyNote:
      "请输入以下 6 位安全验证码以完成 BOOM TEAM 公司账号创建并开启 7 天免费试用（10 分钟内有效）：",
    footerNote: "如非本人操作请忽略此邮件。切勿向任何人透露您的验证码。",
  },
  "zh-TW": {
    subject: (c) => `【BOOM TEAM】您的 6 位信箱驗證碼：${c}`,
    heading: "驗證您的公司管理員信箱",
    bodyNote:
      "請輸入以下 6 位安全驗證碼以完成 BOOM TEAM 公司帳號建立並開啟 7 天免費試用（10 分鐘內有效）：",
    footerNote: "如非本人操作請忽略此信件。切勿向任何人透露您的驗證碼。",
  },
  es: {
    subject: (c) => `Tu código de verificación de 6 dígitos de BOOM TEAM: ${c}`,
    heading: "Verifica tu correo de administrador",
    bodyNote:
      "Introduce este código de 6 dígitos para completar la configuración de tu espacio BOOM TEAM y activar tu prueba gratuita de 7 días (vence en 10 minutos):",
    footerNote:
      "Si no solicitaste este código, puedes ignorar este mensaje. Nunca compartas tus códigos de verificación.",
  },
  fr: {
    subject: (c) => `Votre code de vérification BOOM TEAM à 6 chiffres : ${c}`,
    heading: "Vérifiez votre e-mail administrateur",
    bodyNote:
      "Saisissez ce code à 6 chiffres pour finaliser votre espace BOOM TEAM et activer votre essai gratuit de 7 jours (expire dans 10 minutes) :",
    footerNote:
      "Si vous n'avez pas demandé ce code, ignorez cet e-mail. Ne partagez jamais vos codes de sécurité.",
  },
  ja: {
    subject: (c) => `【BOOM TEAM】6桁の認証コード：${c}`,
    heading: "管理者メールアドレスの確認",
    bodyNote:
      "以下の6桁の認証コードを入力して BOOM TEAM ワークスペースの作成を完了し、7日間の無料トライアルを開始してください（有効期限10分）：",
    footerNote:
      "お心当たりがない場合はこのメールを破棄してください。認証コードは第三者に共有しないでください。",
  },
  th: {
    subject: (c) => `[BOOM TEAM] รหัสยืนยัน 6 หลักของคุณ: ${c}`,
    heading: "ยืนยันอีเมลผู้ดูแลระบบของคุณ",
    bodyNote:
      "กรอกรหัสยืนยัน 6 หลักด้านล่างเพื่อตั้งค่าพื้นที่ทำงาน BOOM TEAM และเปิดใช้งานทดลองใช้ฟรี 7 วัน (หมดอายุใน 10 นาที):",
    footerNote:
      "หากคุณไม่ได้ร้องขอรหัสนี้ โปรดเพิกเฉยต่ออีเมลฉบับนี้ ห้ามเปิดเผยรหัสยืนยันแก่ผู้อื่น",
  },
  vi: {
    subject: (c) => `[BOOM TEAM] Mã xác minh 6 chữ số của bạn: ${c}`,
    heading: "Xác minh email quản trị viên công ty",
    bodyNote:
      "Nhập mã xác minh 6 chữ số dưới đây để hoàn tất thiết lập không gian làm việc BOOM TEAM và kích hoạt 7 ngày dùng thử miễn phí (hết hạn sau 10 phút):",
    footerNote:
      "Nếu bạn không yêu cầu mã này, vui lòng bỏ qua email này. Không chia sẻ mã xác minh với bất kỳ ai.",
  },
};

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

  const copy = OTP_EMAIL_COPY[lang] ?? OTP_EMAIL_COPY.en;
  const formattedCode = `${code.slice(0, 3)} ${code.slice(3)}`;

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:0 auto;padding:28px;border:1px solid #e5e7eb;border-radius:16px;background:#ffffff;">
      <div style="display:flex;align-items:center;gap:10px;">
        <div style="display:inline-block;background:#09090b;padding:6px 9px;border-radius:10px;line-height:1.05;text-align:center;font-family:'Space Grotesk',Inter,Arial,sans-serif;font-weight:800;letter-spacing:0.06em;">
          <div style="color:#ffffff;font-size:10px;">BOOM</div>
          <div style="color:#ff6600;font-size:10px;">TEAM</div>
        </div>
        <div style="font-weight:800;font-size:16px;color:#09090b;letter-spacing:0.03em;">
          BOOM <span style="color:#ff6600;">TEAM</span> <span style="color:#71717a;font-size:11px;font-weight:600;">by BOOM TECH</span>
        </div>
      </div>
      <h2 style="font-size:19px;color:#09090b;margin:18px 0 8px;">${copy.heading}</h2>
      <p style="font-size:13px;color:#52525b;line-height:1.6;margin:0 0 18px;">${copy.bodyNote}</p>
      <div style="margin:20px 0;padding:18px;text-align:center;background:#09090b;color:#ff6600;font-size:32px;font-weight:900;letter-spacing:8px;border-radius:12px;font-family:'JetBrains Mono',monospace;">
        ${formattedCode}
      </div>
      <p style="font-size:11px;color:#71717a;margin-top:16px;">
        ${copy.footerNote}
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
        subject: copy.subject(code),
        html,
      }),
    });
    return { delivered: res.ok, provider: "resend" };
  } catch {
    return { delivered: false, provider: "resend" };
  }
}
