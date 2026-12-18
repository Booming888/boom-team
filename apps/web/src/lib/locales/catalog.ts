/**
 * BOOM TEAM Global Localization Catalog (Single Source of Truth)
 *
 * Easy Version Control Guide:
 * - Bump `LOCALE_CATALOG_VERSION` whenever adding or revising global translations.
 * - `CORE_THREE_LANGS`: Original 3 first-class languages (`en`, `zh-CN`, `zh-TW`).
 * - `GLOBAL_TOP_FIVE_LANGS`: Top 5 global expansion languages (`es`, `fr`, `ja`, `th`, `vi`).
 * - Add new static UI keys to `GLOBAL_PHRASE_CATALOG` (keyed by canonical English text)
 *   or parameterized templates to `DYNAMIC_PHRASE_RULES`.
 */

export const LOCALE_CATALOG_VERSION = "2.3.0";
export const LOCALE_UPDATED_AT = "2026-12-18";

export type CoreThreeLang = "en" | "zh-CN" | "zh-TW";
export type GlobalExpansionLang = "es" | "fr" | "ja" | "th" | "vi";
export type AppLang = CoreThreeLang | GlobalExpansionLang;

export interface LanguageOptionMeta {
  id: AppLang;
  shortLabel: string;
  nativeName: string;
  englishName: string;
  tier: "core" | "global";
  htmlLang: string;
}

export const LANGUAGE_OPTIONS: ReadonlyArray<LanguageOptionMeta> = [
  { id: "en", shortLabel: "EN", nativeName: "English", englishName: "English", tier: "core", htmlLang: "en" },
  { id: "zh-CN", shortLabel: "简中", nativeName: "简体中文", englishName: "Chinese (Simplified)", tier: "core", htmlLang: "zh-CN" },
  { id: "zh-TW", shortLabel: "繁中", nativeName: "繁體中文", englishName: "Chinese (Traditional)", tier: "core", htmlLang: "zh-TW" },
  { id: "es", shortLabel: "ES", nativeName: "Español", englishName: "Spanish", tier: "global", htmlLang: "es" },
  { id: "fr", shortLabel: "FR", nativeName: "Français", englishName: "French", tier: "global", htmlLang: "fr" },
  { id: "ja", shortLabel: "日本語", nativeName: "日本語", englishName: "Japanese", tier: "global", htmlLang: "ja" },
  { id: "th", shortLabel: "ไทย", nativeName: "ไทย", englishName: "Thai", tier: "global", htmlLang: "th" },
  { id: "vi", shortLabel: "VI", nativeName: "Tiếng Việt", englishName: "Vietnamese", tier: "global", htmlLang: "vi" },
];

export function isSupportedAppLang(val: unknown): val is AppLang {
  return (
    typeof val === "string" &&
    LANGUAGE_OPTIONS.some((opt) => opt.id === val)
  );
}

export function detectBrowserAppLang(): AppLang {
  if (typeof navigator === "undefined") return "en";
  const candidates =
    Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language || "en"];

  for (const raw of candidates) {
    const norm = (raw || "").trim().toLowerCase();
    if (!norm) continue;
    if (norm.startsWith("zh")) {
      if (norm.includes("tw") || norm.includes("hk") || norm.includes("mo") || norm.includes("hant")) {
        return "zh-TW";
      }
      return "zh-CN";
    }
    if (norm.startsWith("es")) return "es";
    if (norm.startsWith("fr")) return "fr";
    if (norm.startsWith("ja")) return "ja";
    if (norm.startsWith("th")) return "th";
    if (norm.startsWith("vi")) return "vi";
    if (norm.startsWith("en")) return "en";
  }
  return "en";
}

export type GlobalFiveTuple = readonly [
  es: string,
  fr: string,
  ja: string,
  th: string,
  vi: string,
];

/**
 * Versioned Global Phrase Dictionary: maps canonical English string -> [es, fr, ja, th, vi].
 * (`en`, `zh-CN`, and `zh-TW` are provided directly at `tx(en, zhCN, zhTW)` call sites.)
 */
export const GLOBAL_PHRASE_CATALOG: Readonly<Record<string, GlobalFiveTuple>> = {
  // Navigation & AppShell
  "Team Overview": ["Resumen del equipo", "Aperçu de l'équipe", "チーム概要", "ภาพรวมทีม", "Tổng quan nhóm"],
  "Activity & Reports": ["Actividad e informes", "Activité et rapports", "稼働履歴・レポート", "กิจกรรมและรายงาน", "Hoạt động & Báo cáo"],
  "Team, Projects & Setup": ["Equipo, proyectos e instalación", "Équipe, projets et configuration", "メンバー・案件・導入設定", "ทีม โปรเจกต์ และการติดตั้ง", "Nhóm, Dự án & Cài đặt"],
  "Rules & AI": ["Reglas e IA", "Règles et IA", "効率ルール・AI", "กฎประสิทธิภาพ & AI", "Quy tắc & AI"],
  "Plan & Billing": ["Plan y facturación", "Forfait et facturation", "プラン・請求管理", "แผนและการชำระเงิน", "Gói & Thanh toán"],
  "1. Setup & Download App": ["1. Configurar y descargar app", "1. Configurer et télécharger l'app", "1. 初期設定とアプリ導入", "1. ตั้งค่าและดาวน์โหลดแอป", "1. Thiết lập & Tải ứng dụng"],
  "2. Employees & IDs": ["2. Empleados e IDs", "2. Employés et identifiants", "2. 社員登録・ID管理", "2. พนักงานและรหัสประจำตัว", "2. Nhân viên & Mã ID"],
  "3. 7-Day Free Trial": ["3. Prueba gratis de 7 días", "3. Essai gratuit de 7 jours", "3. 7日間無料トライアル", "3. ทดลองใช้ฟรี 7 วัน", "3. Dùng thử miễn phí 7 ngày"],
  "Get Started": ["Comenzar", "Commencer", "はじめに", "เริ่มต้นใช้งาน", "Bắt đầu"],
  "Overview Home": ["Inicio", "Accueil", "ホーム概要", "หน้าแรก", "Trang chủ"],
  "Create / Sign In": ["Crear cuenta / Iniciar sesión", "Créer un compte / Connexion", "アカウント作成・ログイン", "สร้างบัญชี / เข้าสู่ระบบ", "Tạo tài khoản / Đăng nhập"],
  "Download Desktop App": ["Descargar app de escritorio", "Télécharger l'app bureau", "デスクトップ版ダウンロード", "ดาวน์โหลดแอปคอมพิวเตอร์", "Tải ứng dụng máy tính"],
  "Glossary & Guide": ["Glosario y guía", "Glossaire et guide", "用語集・チャート解説", "คำศัพท์และคู่มือ", "Thuật ngữ & Hướng dẫn"],
  "Glossary & Help": ["Glosario y ayuda", "Glossaire et aide", "用語集・ヘルプ", "คำศัพท์และช่วยเหลือ", "Thuật ngữ & Trợ giúp"],
  "Glossary": ["Glosario", "Glossaire", "用語集", "คู่มือคำศัพท์", "Thuật ngữ"],
  "Super Admin": ["Superadministrador", "Super Admin", "スーパー管理画面", "ผู้ดูแลระบบสูงสุด", "Quản trị tối cao"],
  "View Sample Demo": ["Ver demostración en vivo", "Voir la démo interactive", "サンプルデモを見る", "ดูตัวอย่างเดโม", "Xem bản Demo mẫu"],
  "Live Sales Demo": ["Demo interactiva segura", "Démo interactive isolée", "安全なサンプルデモ", "โหมดทดลองข้อมูลตัวอย่าง", "Chế độ Demo mẫu an toàn"],
  "Quick Setup": ["Configuración rápida", "Configuration rapide", "クイック導入設定", "ตั้งค่าด่วน", "Thiết lập nhanh"],
  "Analytics Locked": ["Panel bloqueado", "Analyses verrouillées", "分析ボード準備中", "แดชบอร์ดยังล็อกอยู่", "Bảng phân tích đang khóa"],
  "Finish setup steps above to unlock real-time dashboards, timelines, and reports.": [
    "Completa los pasos anteriores para desbloquear paneles en tiempo real, líneas de tiempo e informes.",
    "Terminez les étapes ci-dessus pour débloquer les tableaux de bord en direct et les rapports.",
    "上の初期設定を完了すると、リアルタイム看板・タイムライン・レポートが解放されます。",
    "ทำตามขั้นตอนด้านบนให้ครบเพื่อปลดล็อกแดชบอร์ดแบบเรียลไทม์และรายงานทั้งหมด",
    "Hoàn tất các bước thiết lập ở trên để mở khóa bảng điều khiển thời gian thực và báo cáo.",
  ],
  "Workspace": ["Espacio de trabajo", "Espace de travail", "ワークスペース", "พื้นที่ทำงาน", "Không gian làm việc"],
  "Expand sidebar": ["Expandir barra lateral", "Développer le menu", "サイドバーを展開", "ขยายแถบเมนู", "Mở rộng thanh bên"],
  "Collapse sidebar": ["Contraer barra lateral", "Réduire le menu", "サイドバーを折りたたむ", "ย่อแถบเมนู", "Thu gọn thanh bên"],
  "Not Signed In": ["Sin sesión iniciada", "Non connecté", "未ログイン", "ยังไม่ได้เข้าสู่ระบบ", "Chưa đăng nhập"],
  "Create Company or Sign In": ["Crear empresa o iniciar sesión", "Créer une entreprise ou se connecter", "会社アカウント作成・ログイン", "สร้างบริษัทหรือเข้าสู่ระบบ", "Tạo công ty hoặc Đăng nhập"],
  "Return to Real Workspace": ["Volver al espacio real", "Retour à l'espace réel", "本番ワークスペースへ戻る", "กลับสู่พื้นที่ทำงานจริง", "Quay lại không gian thật"],
  "Exit Demo & Create Company": ["Salir de la demo y crear empresa", "Quitter la démo et créer un compte", "デモを終了して会社を作成", "ออกจากเดโมและสร้างบัญชีบริษัท", "Thoát Demo & Tạo công ty"],
  "Exit Demo": ["Salir de demo", "Quitter la démo", "デモ終了", "ออกจากเดโม", "Thoát Demo"],
  "Sign Out": ["Cerrar sesión", "Déconnexion", "ログアウト", "ออกจากระบบ", "Đăng xuất"],
  "Sign In": ["Iniciar sesión", "Connexion", "ログイン", "เข้าสู่ระบบ", "Đăng nhập"],
  "Manage Billing →": ["Gestionar plan →", "Gérer l'abonnement →", "プラン管理 →", "จัดการแพ็กเกจ →", "Quản lý gói →"],
  "Trial Ended · Subscribe →": ["Prueba finalizada · Suscribirse →", "Essai terminé · S'abonner →", "試用終了 · 購読する →", "หมดเวลาทดลอง · สมัครแพ็กเกจ →", "Hết hạn dùng thử · Đăng ký →"],
  "Isolated Sales Demo Mode — Explore live analytics safely with sample data.": [
    "Modo Demo Aislado — Explora métricas en vivo de forma segura con datos de muestra.",
    "Mode Démo Isolé — Explorez les analyses en direct en toute sécurité avec des données fictives.",
    "分離デモモード — サンプルデータでリアルタイム分析を安全に体験中です。",
    "โหมดเดโมแยกส่วน — สำรวจการวิเคราะห์สดได้อย่างปลอดภัยด้วยข้อมูลตัวอย่าง",
    "Chế độ Demo Cô lập — Khám phá phân tích trực tiếp an toàn với dữ liệu mẫu.",
  ],
  "Your 7-day free trial has ended — subscribe via Gumroad to keep live monitoring active.": [
    "Tu prueba gratuita de 7 días ha terminado — suscríbete vía Gumroad para mantener el monitoreo activo.",
    "Votre essai gratuit de 7 jours est terminé — abonnez-vous via Gumroad pour maintenir le suivi en direct.",
    "7日間の無料トライアルが終了しました。リアルタイム監視を継続するには Gumroad からご登録ください。",
    "การทดลองใช้ฟรี 7 วันสิ้นสุดแล้ว — สมัครผ่าน Gumroad เพื่อเปิดใช้งานการติดตามแบบเรียลไทม์ต่อ",
    "7 ngày dùng thử miễn phí đã kết thúc — vui lòng đăng ký qua Gumroad để tiếp tục giám sát trực tiếp.",
  ],
  "Overview": ["Resumen", "Aperçu", "概要", "ภาพรวม", "Tổng quan"],
  "Reports": ["Informes", "Rapports", "レポート", "รายงาน", "Báo cáo"],
  "Team": ["Equipo", "Équipe", "チーム", "ทีม", "Nhóm"],
  "Rules": ["Reglas", "Règles", "ルール", "กฎ", "Quy tắc"],
  "Billing": ["Plan", "Forfait", "請求", "แพ็กเกจ", "Thanh toán"],

  // TopFilterBar & Global Controls
  "Live Sync": ["Sincronización activa", "Synchro en direct", "リアルタイム接続", "ซิงก์สด", "Đồng bộ trực tiếp"],
  "Sample Demo": ["Demo de muestra", "Démo exemple", "サンプルデモ", "โหมดตัวอย่าง", "Bản Demo mẫu"],
  "Connecting...": ["Conectando...", "Connexion...", "接続中...", "กำลังเชื่อมต่อ...", "Đang kết nối..."],
  "Setup In Progress": ["Configuración en curso", "Configuration en cours", "初期設定中", "กำลังตั้งค่า", "Đang thiết lập"],
  "Ready": ["Listo", "Prêt", "準備完了", "พร้อมใช้งาน", "Sẵn sàng"],
  "Today": ["Hoy", "Aujourd'hui", "今日", "วันนี้", "Hôm nay"],
  "7 Days": ["7 días", "7 jours", "過去7日", "7 วัน", "7 ngày"],
  "30 Days": ["30 días", "30 jours", "過去30日", "30 วัน", "30 ngày"],
  "Filters": ["Filtros", "Filtres", "絞り込み", "ตัวกรอง", "Bộ lọc"],
  "From": ["Desde", "Du", "開始", "จาก", "Từ"],
  "To": ["Hasta", "Au", "終了", "ถึง", "Đến"],
  "From Date": ["Fecha inicial", "Date de début", "開始日", "วันที่เริ่มต้น", "Từ ngày"],
  "To Date": ["Fecha final", "Date de fin", "終了日", "วันที่สิ้นสุด", "Đến ngày"],
  "Compare": ["Comparar", "Comparer", "前期比", "เปรียบเทียบ", "So sánh"],
  "Finish Setup to Unlock Analytics": ["Completar configuración", "Terminer la configuration", "初期設定を完了して分析を解放", "ตั้งค่าให้เสร็จเพื่อเปิดแดชบอร์ด", "Hoàn tất thiết lập để mở bảng điều khiển"],
  "AI Summary": ["Resumen IA", "Résumé IA", "AI 要約", "สรุปด้วย AI", "Tóm tắt AI"],
  "Free Local AI Summary": ["Resumen IA local gratuito", "Résumé IA local gratuit", "無料ローカル AI 要約", "สรุป AI ในเครื่องฟรี", "Tóm tắt AI cục bộ miễn phí"],
  "Search": ["Buscar", "Rechercher", "検索", "ค้นหา", "Tìm kiếm"],
  "Quick Search": ["Búsqueda rápida", "Recherche rapide", "クイック検索", "ค้นหาด่วน", "Tìm kiếm nhanh"],
  "Quick View": ["Vista rápida", "Aperçu rapide", "即座にプレビュー", "ดูด่วนทันที", "Xem nhanh"],
  "Active Now": ["Activo ahora", "Actif maintenant", "稼働中", "กำลังทำงาน", "Đang làm việc"],
  "Live Workstation Activity": ["Actividad en vivo", "Activité du poste en direct", "現在のリアルタイム画面", "หน้าต่างที่ใช้งานล่าสุด", "Hoạt động máy tính trực tiếp"],
  "Recent Screen Proofs": ["Capturas recientes", "Captures d'écran récentes", "最新の画面証跡", "ภาพหน้าจอล่าสุด", "Ảnh chụp màn hình gần đây"],
  "Interval Summary": ["Resumen por intervalo", "Résumé par créneau", "時間帯レポート", "สรุปตามช่วงเวลา", "Tóm tắt khung giờ"],
  "Full Audit & Evidence Log": ["Auditoría y registro completo", "Audit complet et preuves", "詳細ログと全証跡を開く", "ดูบันทึกหลักฐานฉบับเต็ม", "Nhật ký kiểm tra & bằng chứng"],
  "Full Profile": ["Perfil completo", "Profil complet", "詳細プロフィール", "โปรไฟล์ฉบับเต็ม", "Hồ sơ chi tiết"],
  "Notifications": ["Notificaciones", "Notifications", "通知・アラート", "การแจ้งเตือน", "Thông báo"],
  "Attention Needed": ["Atención requerida", "Attention requise", "要確認アラート", "รายการที่ต้องตรวจสอบ", "Cần chú ý"],
  "All clear — no alerts or pending approvals.": [
    "Todo en orden — sin alertas ni aprobaciones pendientes.",
    "Tout est en ordre — aucune alerte ni approbation en attente.",
    "未処理のアラートや承認待ちはありません。",
    "เรียบร้อยดี — ไม่มีแจ้งเตือนหรือรายการรออนุมัติ",
    "Tất cả ổn định — không có cảnh báo hay yêu cầu chờ duyệt.",
  ],
  "Create Account": ["Crear cuenta", "Créer un compte", "アカウント作成", "สร้างบัญชีบริษัท", "Tạo tài khoản"],
  "Start Free Account": ["Crear cuenta gratis", "Créer un compte gratuit", "無料で始める", "เริ่มใช้งานฟรี", "Tạo tài khoản miễn phí"],
  "Start Free Company Account": ["Crear cuenta de empresa gratis", "Créer un compte entreprise gratuit", "無料で会社アカウントを作成", "สร้างบัญชีบริษัทฟรี", "Tạo tài khoản công ty miễn phí"],

  // Theme & Language UI
  "Language": ["Idioma", "Langue", "言語", "ภาษา", "Ngôn ngữ"],
  "Select Language": ["Seleccionar idioma", "Choisir la langue", "表示言語を選択", "เลือกภาษา", "Chọn ngôn ngữ"],
  "Language & Appearance": ["Idioma y apariencia", "Langue et apparence", "表示言語とテーマ外観", "ภาษาและโหมดสีหน้าจอ", "Ngôn ngữ & Giao diện"],
  "Choose your workspace display language and Light/Dark theme. You can switch anytime from the top bar.": [
    "Elige el idioma de tu espacio y el modo claro u oscuro. Puedes cambiarlo en cualquier momento en la barra superior.",
    "Choisissez la langue d'affichage et le thème clair ou sombre. Modifiable à tout moment dans la barre supérieure.",
    "表示言語とライト／ダークモードを選択してください。画面上部のバーからいつでも切り替え可能です。",
    "เลือกภาษาที่ต้องการและโหมดสว่าง/มืด คุณสามารถเปลี่ยนได้ตลอดเวลาจากแถบด้านบน",
    "Chọn ngôn ngữ hiển thị và giao diện Sáng/Tối. Bạn có thể đổi bất cứ lúc nào trên thanh công cụ.",
  ],
  "Light Mode": ["Modo claro", "Mode clair", "ライトモード", "โหมดสว่าง", "Chế độ sáng"],
  "Dark Mode": ["Modo oscuro", "Mode sombre", "ダークモード", "โหมดมืด", "Chế độ tối"],
  "Light": ["Claro", "Clair", "ライト", "สว่าง", "Sáng"],
  "Dark": ["Oscuro", "Sombre", "ダーク", "มืด", "Tối"],

  // Landing Page (Modular Intelligence v1.0 — Concise Executive Copy)
  "Why BOOM TEAM": ["Por qué BOOM TEAM", "Pourquoi BOOM TEAM", "選ばれる理由", "ทำไมต้อง BOOM TEAM", "Vì sao chọn BOOM TEAM"],
  "How Setup Works": ["Cómo funciona", "Fonctionnement", "導入の流れ", "ขั้นตอนการใช้งาน", "Quy trình cài đặt"],
  "Features": ["Funciones", "Fonctionnalités", "主な機能", "ฟีเจอร์หลัก", "Tính năng"],
  "Capabilities": ["Capacidades", "Capacités", "主な機能", "ความสามารถหลัก", "Tính năng"],
  "3-Step Setup": ["Configuración en 3 pasos", "Configuration en 3 étapes", "3ステップ導入", "ติดตั้งใน 3 ขั้นตอน", "Cài đặt 3 bước"],
  "Desktop App": ["App de escritorio", "App bureau", "デスクトップ版", "แอปคอมพิวเตอร์", "Ứng dụng máy tính"],
  "PRODUCTIVITY INTELLIGENCE": ["INTELIGENCIA DE PRODUCTIVIDAD", "INTELLIGENCE DE PRODUCTIVITÉ", "生産性インテリジェンス", "ระบบวิเคราะห์ประสิทธิภาพทีม", "TRÍ TUỆ HIỆU SUẤT ĐỘI NGŨ"],
  "Make Every Hour Count": ["Haz que cada hora cuente", "Faites compter chaque heure", "すべての1時間を、価値ある成果へ", "ทำให้ทุกชั่วโมงมีความหมาย", "Tối ưu giá trị từng giờ làm việc"],
  "Understand how time is spent. Help teams work better — with 100% local data ownership.": [
    "Comprende cómo se invierte el tiempo. Ayuda a tu equipo a trabajar mejor con propiedad local total de tus datos.",
    "Comprenez comment le temps est utilisé. Aidez vos équipes à mieux travailler, avec des données 100 % locales.",
    "時間の使われ方を可視化し、チームの働き方を改善。データは100%ローカル管理で安心です。",
    "เข้าใจการใช้เวลาทำงานอย่างชัดเจน ช่วยให้ทีมทำงานได้ดีขึ้น พร้อมข้อมูลที่ปลอดภัยบนเครื่องของคุณ 100%",
    "Hiểu rõ cách sử dụng thời gian. Giúp đội ngũ làm việc hiệu quả hơn với quyền sở hữu dữ liệu cục bộ 100%.",
  ],
  "Start 7-Day Free Trial": ["Iniciar prueba gratis de 7 días", "Essai gratuit de 7 jours", "7日間無料で試す", "เริ่มทดลองใช้ฟรี 7 วัน", "Dùng thử miễn phí 7 ngày"],
  "Explore Live Demo": ["Explorar demo en vivo", "Explorer la démo en direct", "ライブデモを体験", "ดูตัวอย่างเดโมสด", "Trải nghiệm Demo trực tiếp"],
  "Zero cloud storage": ["Cero almacenamiento en la nube", "Zéro stockage cloud", "クラウド保存ゼロ", "ไม่เก็บข้อมูลบนคลาวด์", "Không lưu trữ đám mây"],
  "No employee email needed": ["Sin correo corporativo obligatorio", "Sans e-mail employé requis", "社員メール不要で連携", "ไม่ต้องใช้อีเมลพนักงาน", "Không cần email nhân viên"],
  "Auto-updating desktop app": ["App de escritorio autoactualizable", "App bureau à mise à jour auto", "自動更新デスクトップアプリ", "อัปเดตแอปอัตโนมัติ", "Tự động cập nhật phiên bản mới"],
  "Team hours": ["Horas del equipo", "Heures d'équipe", "チーム稼働時間", "ชั่วโมงทีม", "Giờ làm của nhóm"],
  "Utilization": ["Utilización", "Utilisation", "集中稼働率", "อัตราประสิทธิภาพ", "Tỷ lệ hiệu suất"],
  "Active stations": ["Equipos activos", "Postes actifs", "稼働中PC", "เครื่องที่ออนไลน์", "Máy đang hoạt động"],
  "Weekly trend": ["Tendencia semanal", "Tendance hebdo", "週間トレンド", "แนวโน้มรายสัปดาห์", "Xu hướng tuần"],
  "Clarity over noise.": ["Claridad sobre el ruido.", "La clarté avant le bruit.", "ノイズを排し、本質を可視化。", "ชัดเจน ตรงประเด็น ไม่ซับซ้อน", "Rõ ràng, minh bạch, không nhiễu."],
  "Activity & 24h Timelines": ["Actividad y línea de 24 h", "Activité et frise 24h", "稼働履歴・24時間タイムライン", "กิจกรรมและไทม์ไลน์ 24 ชม.", "Hoạt động & Dòng thời gian 24h"],
  "Minute-by-minute work blocks, active apps, and smart call detection without keystroke logging.": [
    "Bloques de trabajo minuto a minuto, apps activas y detección inteligente de llamadas sin registrar teclas.",
    "Blocs d'activité minute par minute, applications actives et détection d'appels sans enregistrement clavier.",
    "分単位の稼働ブロック、使用アプリ、通話会議の自動認識。キー入力記録は一切行いません。",
    "แสดงบล็อกการทำงานรายนาที แอปที่ใช้งาน และตรวจจับการประชุมอัตโนมัติโดยไม่บันทึกการพิมพ์",
    "Khối làm việc từng phút, ứng dụng đang mở và nhận diện cuộc họp thông minh, không ghi phím bấm.",
  ],
  "Utilization & Attendance": ["Utilización y asistencia", "Utilisation et présence", "稼働率・勤怠レポート", "ประสิทธิภาพและการเข้างาน", "Hiệu suất & Chấm công"],
  "Automatic clock-in/out, weekly trends, offline time review, and 1-click payroll CSV export.": [
    "Entrada y salida automáticas, tendencias semanales, revisión de tiempo externo y exportación CSV en 1 clic.",
    "Pointage auto, tendances hebdomadaires, validation hors ligne et export CSV paie en un clic.",
    "出退勤の自動集計、週間推移、外出時間の承認、ワンクリック給与CSV出力に対応。",
    "บันทึกเวลาเข้า-ออกอัตโนมัติ แนวโน้มรายสัปดาห์ อนุมัติเวลานอกสถานที่ และส่งออก CSV ทันที",
    "Tự động ghi nhận giờ vào/ra, xu hướng tuần, duyệt giờ ngoại tuyến và xuất CSV bảng lương 1 chạm.",
  ],
  "Local-First Privacy": ["Privacidad local primero", "Confidentialité locale", "ローカル主権のプライバシー", "ความเป็นส่วนตัวแบบ Local-First", "Bảo mật dữ liệu cục bộ"],
  "Telemetry and visual proof stay on your devices — giving operators full visibility with zero cloud risk.": [
    "Las métricas y capturas permanecen en tus dispositivos: visibilidad total sin riesgo en la nube.",
    "Les métriques et captures restent sur vos appareils : visibilité complète sans exposition cloud.",
    "稼働ログと証跡は端末内にのみ保存。クラウド流出リスクゼロで透明性の高い運営を実現します。",
    "ข้อมูลกิจกรรมและภาพหน้าจออยู่บนอุปกรณ์ของคุณ 100% โปร่งใสและปลอดภัยไร้ความเสี่ยงคลาวด์",
    "Nhật ký hoạt động và hình ảnh lưu trực tiếp trên thiết bị của bạn — minh bạch tuyệt đối, không rủi ro đám mây.",
  ],
  "Live in 3 minutes.": ["Listo en 3 minutos.", "Opérationnel en 3 minutes.", "わずか3分で導入完了。", "เริ่มต้นใช้งานได้ใน 3 นาที", "Triển khai trong 3 phút."],
  "Create workspace": ["Crear espacio", "Créer l'espace", "ワークスペース作成", "สร้างพื้นที่ทำงาน", "Tạo không gian làm việc"],
  "Verify your admin email and receive your 6-digit Company ID.": [
    "Verifica tu correo de administrador y obtén el ID de 6 dígitos de tu empresa.",
    "Vérifiez votre e-mail administrateur et recevez votre ID Entreprise à 6 chiffres.",
    "管理者メールを認証し、6桁の会社アカウントIDを発行します。",
    "ยืนยันอีเมลผู้ดูแลและรับรหัสบริษัท 6 หลักทันที",
    "Xác minh email quản trị và nhận Mã Công ty 6 chữ số.",
  ],
  "Assign employee IDs": ["Asignar IDs al equipo", "Attribuer les IDs", "社員番号を割り当て", "กำหนดรหัสพนักงาน", "Cấp mã nhân viên"],
  "Add EMP-001, EMP-002 in seconds — corporate email addresses optional.": [
    "Añade EMP-001, EMP-002 en segundos; el correo corporativo es opcional.",
    "Ajoutez EMP-001, EMP-002 en quelques secondes — e-mail professionnel facultatif.",
    "EMP-001 などの社員番号を即座に発行。社員用メールアドレスは不要です。",
    "สร้างรหัสเช่น EMP-001 ได้ในไม่กี่วินาที ไม่จำเป็นต้องมีอีเมลบริษัท",
    "Tạo mã EMP-001, EMP-002 trong vài giây — không bắt buộc email công ty.",
  ],
  "Connect desktop app": ["Conectar app de escritorio", "Connecter l'app bureau", "デスクトップアプリ接続", "เชื่อมต่อแอปบนคอมพิวเตอร์", "Kết nối ứng dụng máy tính"],
  "Install on Windows, macOS, or Linux. Updates install automatically.": [
    "Instala en Windows, macOS o Linux. Las nuevas versiones se actualizan automáticamente.",
    "Installez sur Windows, macOS ou Linux. Mises à jour automatiques en arrière-plan.",
    "Windows・macOS・Linux対応。新バージョン公開時は自動でアップデートされます。",
    "รองรับ Windows, macOS และ Linux พร้อมอัปเดตเวอร์ชันใหม่อัตโนมัติ",
    "Cài đặt trên Windows, macOS hoặc Linux. Tự động cập nhật khi có bản mới.",
  ],
  "Ready to see how your team works?": [
    "¿Listo para ver cómo trabaja tu equipo?",
    "Prêt à clarifier le temps de votre équipe ?",
    "チームの時間を、もっと明確にしませんか？",
    "พร้อมยกระดับประสิทธิภาพทีมของคุณหรือยัง?",
    "Sẵn sàng tối ưu hiệu suất đội ngũ của bạn?",
  ],

  // Employee Pulse Card & Dashboard Metrics
  "Active": ["Activo", "Actif", "稼働中", "กำลังทำงาน", "Đang làm việc"],
  "In Meeting": ["En reunión", "En réunion", "会議・通話中", "ประชุมอยู่", "Đang họp"],
  "Idle": ["Inactivo", "Inactif", "離席・待機", "ไม่มีการเคลื่อนไหว", "Nhàn rỗi"],
  "Pending Setup": ["Instalación pendiente", "Installation en attente", "未インストール", "รอติดตั้งแอป", "Chờ cài đặt"],
  "Offline": ["Desconectado", "Hors ligne", "オフライン", "ออฟไลน์", "Ngoại tuyến"],
  "High Distraction": ["Alta distracción", "Forte distraction", "集中低下アラート", "เสียสมาธิสูง", "Mất tập trung cao"],
  "Watch": ["Observar", "À surveiller", "要注意", "ควรติดตาม", "Cần lưu ý"],
  "Focus Score": ["Puntaje enfoque", "Score focus", "集中スコア", "คะแนนโฟกัส", "Điểm tập trung"],
  "Focus": ["Enfoque", "Focus", "集中", "โฟกัส", "Tập trung"],
  "Meeting": ["Reunión", "Réunion", "会議", "ประชุม", "Họp"],
  "Neutral": ["Neutral", "Neutre", "中立", "ทั่วไป", "Trung lập"],
  "Alert": ["Alerta", "Alerte", "注意", "เตือน", "Cảnh báo"],
  "Productive": ["Productivo", "Productif", "生産的", "มีประสิทธิภาพ", "Hiệu quả"],
  "Unproductive": ["Improductivo", "Improductif", "非生産的", "เสียสมาธิ", "ém hiệu quả"],
  "Tracked": ["Registrado", "Suivi", "稼働時間", "เวลาที่บันทึก", "Đã ghi nhận"],
  "Focus + Meet": ["Enfoque + Reunión", "Focus + Réunion", "集中＋会議", "โฟกัส + ประชุม", "Tập trung + Họp"],
  "Idle / HID": ["Inactivo / HID", "Inactif / HID", "待機・入力率", "เวลาว่าง / อินพุต", "Nhàn rỗi / Thao tác"],
  "Alert / Week": ["Distracción / Sem.", "Distraction / Sem.", "非効率 / 今週計", "เสียสมาธิ / สัปดาห์", "Mất tập trung / Tuần"],
  "24h Activity Strip": ["Franja de 24 h", "Frise d'activité 24h", "24時間稼働バー", "แถบกิจกรรม 24 ชม.", "Thanh hoạt động 24h"],
  "Productivity Mix": ["Mezcla productiva", "Mix productivité", "稼働バランス", "สัดส่วนประสิทธิภาพ", "Cơ cấu hiệu suất"],
  "Mon–Sun": ["Lun–Dom", "Lun–Dim", "月〜日推移", "จ.–อา.", "T2–CN"],
  "Top Apps, Files & Websites": ["Apps, archivos y sitios principales", "Apps, fichiers et sites principaux", "主な使用アプリ・書類・Webサイト", "แอป ไฟล์ และเว็บไซต์หลัก", "Ứng dụng, Tệp & Web chính"],
  "Inspect Screen": ["Ver captura", "Inspecter l'écran", "画面を拡大確認", "ดูภาพหน้าจอ", "Xem ảnh màn hình"],
  "Latest Proof": ["Última captura", "Dernière capture", "最新キャプチャ", "ภาพล่าสุด", "Ảnh mới nhất"],
  "Full Analytics": ["Análisis completo", "Analyse complète", "詳細分析へ", "ดูการวิเคราะห์เชิงลึก", "Phân tích chi tiết"],
  "Copy Pair Link": ["Copiar enlace", "Copier le lien", "連携リンクをコピー", "คัดลอกลิงก์จับคู่", "Sao chép liên kết"],
  "Copied": ["Copiado", "Copié", "コピー済", "คัดลอกแล้ว", "Đã chép"],
  "Copied!": ["¡Copiado!", "Copié !", "コピーしました！", "คัดลอกแล้ว!", "Đã sao chép!"],
  "Saved Locally": ["Guardado local", "Stocké localement", "ローカル保存済", "บันทึกในเครื่อง", "Lưu cục bộ"],
  "Drive Synced": ["Sincr. con Drive", "Synchro Drive", "Drive同期済", "ซิงก์กับ Drive", "Đã đồng bộ Drive"],

  // Onboarding, Download & Setup
  "BUSINESS OWNER LAUNCHPAD": ["PANEL DE INICIO EMPRESARIAL", "LANCEMENT ENTREPRISE", "オーナー導入ガイド", "ศูนย์เริ่มต้นสำหรับเจ้าของธุรกิจ", "TRUNG TÂM KHỞI ĐỘNG DOANH NGHIỆP"],
  "Setup Progress": ["Progreso", "Progression", "設定進捗", "ความคืบหน้า", "Tiến độ thiết lập"],
  "1. Workspace & Team Size": ["1. Espacio y tamaño de equipo", "1. Espace et taille d'équipe", "1. 会社名・言語・規模設定", "1. พื้นที่ทำงานและขนาดทีม", "1. Không gian & Quy mô nhóm"],
  "2. Add Employee & Install": ["2. Empleados e instalador", "2. Employés et installation", "2. 社員追加・アプリ導入", "2. เพิ่มพนักงานและติดตั้งแอป", "2. Thêm nhân viên & Cài đặt"],
  "3. Verify Live Data": ["3. Verificar datos en vivo", "3. Vérifier le flux en direct", "3. リアルタイム同期の確認", "3. ตรวจสอบข้อมูลสด", "3. Xác minh dữ liệu trực tiếp"],
  "4. Activate Plan / Launch": ["4. Activar prueba / Abrir panel", "4. Activer l'essai / Ouvrir", "4. トライアル開始・看板を開く", "4. เปิดใช้งาน / เข้าแดชบอร์ด", "4. Kích hoạt / Mở bảng điều khiển"],
  "Step 1: Workspace Name & Expected Team Size": [
    "Paso 1: Idioma, nombre de empresa y tamaño del equipo",
    "Étape 1 : Langue, nom de l'espace et taille de l'équipe",
    "ステップ 1：表示言語・会社名・予定人数の設定",
    "ขั้นตอนที่ 1: ภาษา ชื่อบริษัท และจำนวนพนักงาน",
    "Bước 1: Ngôn ngữ, Tên công ty & Quy mô nhân sự",
  ],
  "Company / Workspace Name": ["Nombre de la empresa / espacio", "Nom de l'entreprise / espace", "会社名・ワークスペース名", "ชื่อบริษัท / พื้นที่ทำงาน", "Tên công ty / Không gian làm việc"],
  "Company Account ID (For Employee Pairing)": ["ID de empresa (para vincular PC)", "ID Entreprise (pour appairer les PC)", "会社アカウントID（社員PC連携用）", "รหัสบริษัท (สำหรับเชื่อมต่อเครื่องพนักงาน)", "Mã ID Công ty (để ghép nối máy nhân viên)"],
  "Expected Team Size (Tracked Employees)": ["Tamaño estimado del equipo", "Effectif suivi prévu", "監視予定の社員数（シート数）", "จำนวนพนักงานที่ต้องการติดตาม", "Số lượng nhân viên dự kiến theo dõi"],
  "Employee PC Lock Password (Prevent Uninstall & Stop)": [
    "Contraseña de bloqueo en PC de empleados (evita desinstalar o pausar)",
    "Mot de passe de verrouillage PC employé (anti-désinstallation/arrêt)",
    "社員PCロック用パスワード（勝手な終了・アンインストール防止）",
    "รหัสผ่านล็อกเครื่องพนักงาน (ป้องกันการถอนการติดตั้งหรือหยุดแอป)",
    "Mật khẩu khóa máy nhân viên (chống gỡ cài đặt hoặc tắt theo dõi)",
  ],
  "Lock Active": ["Bloqueo activo", "Verrou actif", "ロック有効", "เปิดล็อกแล้ว", "Đã bật khóa"],
  "Copy": ["Copiar", "Copier", "コピー", "คัดลอก", "Sao chép"],
  "Cancel": ["Cancelar", "Annuler", "キャンセル", "ยกเลิก", "Hủy"],
  "Done": ["Listo", "Terminé", "完了", "เสร็จสิ้น", "Hoàn tất"],
  "Saving...": ["Guardando...", "Enregistrement...", "保存中...", "กำลังบันทึก...", "Đang lưu..."],
  "Save & Add First Employee": ["Guardar y añadir empleados", "Enregistrer et ajouter un employé", "保存して社員登録へ進む", "บันทึกและเพิ่มพนักงานคนแรก", "Lưu & Thêm nhân viên đầu tiên"],
  "Download BOOM TEAM Desktop App": ["Descargar BOOM TEAM para escritorio", "Télécharger l'application bureau BOOM TEAM", "BOOM TEAM デスクトップアプリをダウンロード", "ดาวน์โหลดแอปคอมพิวเตอร์ BOOM TEAM", "Tải ứng dụng máy tính BOOM TEAM"],
  "Download Installer": ["Descargar instalador", "Télécharger l'installateur", "インストーラーを入手", "ดาวน์โหลดตัวติดตั้ง", "Tải bộ cài đặt"],
  "Recommended": ["Recomendado", "Recommandé", "推奨", "แนะนำ", "Khuyên dùng"],
  "3-Step Workstation Pairing": ["Vinculación en 3 pasos", "Appairage du poste en 3 étapes", "社員PCの3ステップ簡単連携", "เชื่อมต่อคอมพิวเตอร์พนักงานใน 3 ขั้นตอน", "Ghép nối máy tính nhân viên trong 3 bước"],

  // Settings & Policy
  "AI Rules & Matrix": ["Reglas IA y catálogo", "Règles IA et matrice", "AI分類・ルール一覧", "กฎ AI และการจำแนกแอป", "Quy tắc AI & Danh mục"],
  "Tracking Policy": ["Política de seguimiento", "Politique de suivi", "トラッキング設定", "นโยบายการติดตาม", "Chính sách theo dõi"],
  "Backup & Cloud Sync": ["Respaldo y nube", "Sauvegarde et Cloud", "バックアップ・クラウド同期", "สำรองข้อมูลและคลาวด์", "Sao lưu & Đám mây"],
  "Roles & Access": ["Roles y permisos", "Rôles et accès", "権限・ロール管理", "สิทธิ์การใช้งาน", "Vai trò & Quyền hạn"],
  "Settings Hub & AI Rule Classifier": ["Centro de ajustes y clasificador IA", "Paramètres et classification IA", "システム設定・AIアプリ自動分類", "ศูนย์ตั้งค่าระบบและตัวจัดหมวดหมู่ AI", "Trung tâm Cài đặt & Phân loại AI"],
  "Desktop Agent Tracking Policies": ["Políticas del agente de escritorio", "Politiques de l'agent bureau", "デスクトップ追跡ポリシー", "นโยบายการทำงานของแอปบนคอมพิวเตอร์", "Chính sách theo dõi trên máy tính"],
  "Save & Push Policy": ["Guardar y aplicar política", "Enregistrer et déployer", "設定を保存して全PCへ配信", "บันทึกและส่งนโยบายไปยังเครื่องพนักงาน", "Lưu & Đồng bộ chính sách"],

  // Command Palette & Glossary
  "Navigation": ["Navegación", "Navigation", "ページ移動", "นำทาง", "Điều hướng"],
  "Employees": ["Empleados", "Employés", "社員プロフィール", "พนักงาน", "Nhân viên"],
  "Quick Actions": ["Acciones rápidas", "Actions rapides", "クイック操作", "คำสั่งด่วน", "Thao tác nhanh"],
  "Navigate": ["Navegar", "Naviguer", "選択", "เลื่อน", "Di chuyển"],
  "Open": ["Abrir", "Ouvrir", "開く", "เปิด", "Mở"],
  "Close": ["Cerrar", "Fermer", "閉じる", "ปิด", "Đóng"],
  "All Topics": ["Todos los temas", "Tous les sujets", "すべて", "ทุกหัวข้อ", "Tất cả chủ đề"],
  "Productivity Metrics": ["Métricas de productividad", "Indicateurs de productivité", "生産性・アラート指標", "ตัวชี้วัดประสิทธิภาพ", "Chỉ số năng suất"],
  "Reading Charts": ["Lectura de gráficos", "Lecture des graphiques", "チャートの見方", "วิธีอ่านกราฟ", "Cách đọc biểu đồ"],
  "Setup & AI Rules": ["Configuración y reglas IA", "Configuration et IA", "初期設定・AIルール", "การตั้งค่าและกฎ AI", "Thiết lập & Quy tắc AI"],
  "Subscriptions": ["Suscripciones", "Abonnements", "プラン・ライセンス", "การสมัครใช้งาน", "Gói đăng ký"],
  "GLOSSARY & CHART GUIDE": ["GLOSARIO Y GUÍA DE GRÁFICOS", "GLOSSAIRE ET GUIDE DES GRAPHIQUES", "用語集・チャート読解ガイド", "คู่มือคำศัพท์และการอ่านกราฟ", "CẨM NANG THUẬT NGỮ & BIỂU ĐỒ"],
  "How Every Metric, Alert & Chart Works": [
    "Cómo funciona cada métrica, alerta y gráfico",
    "Fonctionnement de chaque indicateur, alerte et graphique",
    "すべての指標・アラート・チャートの仕組み",
    "อธิบายวิธีคำนวณทุกตัวชี้วัด การแจ้งเตือน และกราฟอย่างชัดเจน",
    "Giải thích chi tiết cách hoạt động của mọi chỉ số, cảnh báo và biểu đồ",
  ],

  // Company Timezone & Dual-Point Working Hours Schedule
  "Company Timezone & Working Hours Window": [
    "Zona horaria de la empresa y horario laboral",
    "Fuseau horaire de l'entreprise et horaires de travail",
    "会社のタイムゾーンと標準勤務時間帯",
    "เขตเวลาบริษัทและช่วงเวลาทำงานมาตรฐาน",
    "Múi giờ công ty & Khung giờ làm việc",
  ],
  "Company Timezone": [
    "Zona horaria de la empresa",
    "Fuseau horaire de l'entreprise",
    "会社のタイムゾーン",
    "เขตเวลาบริษัท",
    "Múi giờ công ty",
  ],
  "Detect Local": [
    "Detectar hora local",
    "Détecter le fuseau local",
    "現在地のタイムゾーンを検出",
    "ตรวจจับเขตเวลาปัจจุบัน",
    "Tự nhận diện múi giờ",
  ],
  "Drag Start & End Handles to Set Working Hours": [
    "Arrastra los puntos de inicio y fin para fijar el horario laboral",
    "Faites glisser les poignées de début et de fin pour définir les heures de travail",
    "左右のハンドルをドラッグして勤務時間帯を設定",
    "ลากปุ่มเริ่มต้นและสิ้นสุดเพื่อกำหนดเวลาทำงาน",
    "Kéo hai điểm đầu & cuối để đặt giờ làm việc",
  ],
  "24-hour tracking stays active continuously; drag either point or slide the orange bar.": [
    "El seguimiento de 24 horas sigue activo; arrastra cualquier punto o desliza la barra naranja.",
    "Le suivi 24h/24 reste actif en continu ; glissez un point ou déplacez la barre orange.",
    "24時間連続記録を維持したまま、両端の点またはオレンジのバーをドラッグして調整できます。",
    "ระบบยังคงบันทึกต่อเนื่องตลอด 24 ชั่วโมง ลากจุดซ้าย-ขวาหรือเลื่อนแถบสีส้มเพื่อปรับกะงาน",
    "Hệ thống vẫn ghi nhận liên tục 24 giờ; kéo hai nút hoặc trượt thanh màu cam để chỉnh ca làm.",
  ],
  "Start": ["Inicio", "Début", "開始", "เริ่มงาน", "Bắt đầu"],
  "End": ["Fin", "Fin", "終了", "เลิกงาน", "Kết thúc"],
  "Workdays:": ["Días laborales:", "Jours ouvrés :", "稼働曜日:", "วันทำงาน:", "Ngày làm việc:"],
  "Mon": ["Lun", "Lun", "月", "จ.", "T2"],
  "Tue": ["Mar", "Mar", "火", "อ.", "T3"],
  "Wed": ["Mié", "Mer", "水", "พ.", "T4"],
  "Thu": ["Jue", "Jeu", "木", "พฤ.", "T5"],
  "Fri": ["Vie", "Ven", "金", "ศ.", "T6"],
  "Sat": ["Sáb", "Sam", "土", "ส.", "T7"],
  "Sun": ["Dom", "Dim", "日", "อา.", "CN"],
  "Scope productivity & alerts to working hours (24h timeline kept)": [
    "Ajustar productividad y alertas al horario laboral (se conserva línea de 24h)",
    "Calculer productivité et alertes sur les heures ouvrées (chronologie 24h conservée)",
    "生産性・アラート計算を勤務時間帯に適用（24時間タイムラインは保持）",
    "คำนวณประสิทธิภาพและการแจ้งเตือนตามเวลาทำงาน (ยังคงแสดงไทม์ไลน์ 24 ชม.)",
    "Tính năng suất & cảnh báo theo giờ làm việc (vẫn giữ dòng thời gian 24h)",
  ],
  "Desktop Agent & Working Hours Policy": [
    "Zona horaria, horario laboral y políticas del agente",
    "Fuseau horaire, horaires ouvrés et politique de l'agent",
    "タイムゾーン・標準勤務時間・追跡ポリシー",
    "เขตเวลา เวลาทำงาน และนโยบายแอปติดตาม",
    "Múi giờ, Giờ làm việc & Chính sách theo dõi",
  ],
  "24h All": ["24h Completo", "24h Complet", "24時間全体", "เต็ม 24 ชม.", "Toàn bộ 24h"],
  "Shift": ["Horario", "Horaire", "勤務帯", "กะงาน", "Ca làm"],
  "24h Full Calc": ["Cálculo 24h", "Calcul 24h", "24時間集計", "คำนวณ 24 ชม.", "Tính đủ 24h"],
  "after-hours": ["fuera de turno", "hors horaire", "時間外", "นอกเวลา", "ngoài giờ"],

  // Automated Time-Interval Productivity Notifications
  "Interval Reports": ["Informes por tramo", "Rapports par créneau", "時間帯レポート", "สรุปตามช่วงเวลา", "Báo cáo theo khung giờ"],
  "Automated Productivity Feed": [
    "Notificaciones automáticas de productividad",
    "Flux automatique de productivité",
    "時間帯別・自動生産性フィード",
    "การแจ้งเตือนสรุปประสิทธิภาพอัตโนมัติ",
    "Bảng thông báo năng suất tự động",
  ],
  "Automated Time-Interval Productivity Feed": [
    "Resumen automático de productividad por intervalo",
    "Synthèse automatique de productivité par créneau",
    "時間帯別・自動生産性サマリー通知",
    "ระบบแจ้งเตือนวิเคราะห์ประสิทธิภาพตามช่วงเวลาอัตโนมัติ",
    "Thông báo phân tích năng suất tự động theo khung giờ",
  ],
  "Auto-Notify Cadence:": ["Frecuencia automática:", "Fréquence auto :", "自動通知間隔:", "ความถี่แจ้งเตือน:", "Chu kỳ thông báo:"],
  "Every 1h": ["Cada 1h", "Toutes les 1h", "1時間ごと", "ทุก 1 ชม.", "Mỗi 1 giờ"],
  "Every 4h": ["Cada 4h", "Toutes les 4h", "4時間ごと", "ทุก 4 ชม.", "Mỗi 4 giờ"],
  "Every 8h": ["Cada 8h", "Toutes les 8h", "8時間ごと", "ทุก 8 ชม.", "Mỗi 8 giờ"],
  "Manual Only": ["Solo manual", "Manuel", "手動のみ", "กดดูเอง", "Thủ công"],
  "Post Report": ["Generar", "Générer", "通知を生成", "สร้างสรุป", "Tạo báo cáo"],
  "Open Feed →": ["Abrir notificaciones →", "Ouvrir le flux →", "通知フィードを開く →", "เปิดกล่องแจ้งเตือน →", "Mở thông báo →"],

  // MECE Schedule Modes, Lunch Break, AI Workflow Script & Feature Requests
  "Choose Tracking & Productivity Mode": [
    "Elegir modo de seguimiento y cálculo de productividad",
    "Choisir le mode de suivi et de productivité",
    "勤務体系・生産性集計モードを選択",
    "เลือกรูปแบบการคำนวณเวลาทำงานและประสิทธิภาพ",
    "Chọn chế độ theo dõi & tính năng suất",
  ],
  "Standard Shift + Lunch": [
    "Turno estándar + Almuerzo",
    "Horaire standard + Pause déjeuner",
    "標準シフト＋昼休み除外",
    "กะมาตรฐาน + พักเที่ยง",
    "Ca tiêu chuẩn + Nghỉ trưa",
  ],
  "Best for Teams": ["Ideal equipos", "Idéal équipes", "チーム推奨", "แนะนำสำหรับทีม", "Tốt nhất cho nhóm"],
  "Continuous Shift": [
    "Turno continuo",
    "Horaire continu",
    "連続シフト（休憩除外なし）",
    "กะต่อเนื่อง (ไม่หักพักเที่ยง)",
    "Ca làm liên tục",
  ],
  "Solo / 24h Flexible": [
    "Solo / 24h Flexible",
    "Solo / 24h Flexible",
    "1人会社・24時間フレックス",
    "บริษัทคนเดียว / ยืดหยุ่น 24 ชม.",
    "Cá nhân / Linh hoạt 24h",
  ],
  "24h Flexible Mode": [
    "Modo flexible 24h",
    "Mode flexible 24h",
    "24時間フレックス集計",
    "โหมดยืดหยุ่น 24 ชม.",
    "Chế độ linh hoạt 24h",
  ],
  "break excluded": [
    "pausa excluida",
    "pause exclue",
    "休憩除外済",
    "ไม่นับเวลาพัก",
    "đã trừ giờ nghỉ",
  ],
  "Break Start": ["Inicio pausa", "Début pause", "休憩開始", "เริ่มพัก", "Bắt đầu nghỉ"],
  "Break End": ["Fin pausa", "Fin pause", "休憩終了", "สิ้นสุดพัก", "Kết thúc nghỉ"],
  "Exclude Daily Lunch / Rest Break (e.g. 12:00 – 13:00)": [
    "Excluir pausa diaria de almuerzo / descanso (ej. 12:00 – 13:00)",
    "Exclure la pause déjeuner / repos quotidienne (ex. 12:00 – 13:00)",
    "毎日の昼休み・休憩時間を除外する（例：12:00 – 13:00）",
    "ยกเว้นเวลาพักเที่ยงรายวัน (เช่น 12:00 – 13:00)",
    "Loại trừ giờ nghỉ trưa hàng ngày (VD: 12:00 – 13:00)",
  ],
  "1-Click AI Workflow, Routine & Automation Prompt": [
    "Script IA en 1 clic: flujo de trabajo, rutina y automatización",
    "Script IA en 1 clic : flux de travail, routine et automatisation",
    "ワンクリック AI 業務フロー・日課・自動化分析プロンプト",
    "สคริปต์ AI วิเคราะห์เวิร์กโฟลว์ กิจวัตร และงานซ้ำในคลิกเดียว",
    "Script AI 1 chạm: Phân tích quy trình, thói quen & tự động hóa",
  ],
  "Copy AI Script": ["Copiar script IA", "Copier le script IA", "AIスクリプトをコピー", "คัดลอกสคริปต์ AI", "Chép Script AI"],
  "Copied Script!": ["¡Script copiado!", "Script copié !", "コピー完了！", "คัดลอกสคริปต์แล้ว!", "Đã chép Script!"],
  "View Script": ["Ver script", "Aperçu", "プレビュー", "ดูสคริปต์", "Xem trước"],
  "Copy Full Script": ["Copiar script completo", "Copier tout le script", "全文をコピー", "คัดลอกทั้งหมด", "Chép toàn bộ"],
  "Productivity Feed": ["Resumen horario", "Flux productivité", "時間帯通知", "สรุปตามช่วงเวลา", "Bảng năng suất"],
  "Feature Request": ["Sugerir función", "Suggérer une fonction", "機能リクエスト", "เสนอฟีเจอร์ใหม่", "Đề xuất tính năng"],
  "💡 Feature Request": ["💡 Sugerir función", "💡 Idée / Fonction", "💡 機能リクエスト", "💡 เสนอฟีเจอร์", "💡 Đề xuất tính năng"],
  "Send to Developer": ["Enviar al equipo", "Envoyer aux développeurs", "開発チームへ送信", "ส่งถึงทีมพัฒนา", "Gửi tới nhà phát triển"],
};

interface DynamicPhraseRule {
  pattern: RegExp;
  render: (match: RegExpMatchArray, lang: GlobalExpansionLang) => string;
}

const DYNAMIC_PHRASE_RULES: ReadonlyArray<DynamicPhraseRule> = [
  {
    pattern: /^All Staff \((\d+)\)$/,
    render: (m, l) =>
      ({
        es: `Todo el equipo (${m[1]})`,
        fr: `Tout l'effectif (${m[1]})`,
        ja: `全メンバー (${m[1]})`,
        th: `พนักงานทั้งหมด (${m[1]})`,
        vi: `Toàn bộ nhân sự (${m[1]})`,
      })[l],
  },
  {
    pattern: /^Upgrade \((\d+) Seats\)$/,
    render: (m, l) =>
      ({
        es: `Suscribir (${m[1]} puestos)`,
        fr: `Mettre à niveau (${m[1]} postes)`,
        ja: `アップグレード (${m[1]}席)`,
        th: `อัปเกรด (${m[1]} ที่นั่ง)`,
        vi: `Nâng cấp (${m[1]} chỗ)`,
      })[l],
  },
  {
    pattern: /^7-Day Free Trial: (\d+)d (\d+)h left$/,
    render: (m, l) =>
      ({
        es: `Prueba gratis 7d: quedan ${m[1]}d ${m[2]}h`,
        fr: `Essai gratuit 7j : ${m[1]}j ${m[2]}h restants`,
        ja: `7日間無料試用：残り ${m[1]}日 ${m[2]}時間`,
        th: `ทดลองฟรี 7 วัน: เหลือ ${m[1]} วัน ${m[2]} ชม.`,
        vi: `Dùng thử 7 ngày: còn ${m[1]}n ${m[2]}g`,
      })[l],
  },
  {
    pattern: /^7-Day Free Trial Active · (\d+)d (\d+)h remaining before Day 8 billing\.$/,
    render: (m, l) =>
      ({
        es: `Prueba gratuita de 7 días activa · Quedan ${m[1]}d ${m[2]}h antes del día 8.`,
        fr: `Essai gratuit de 7 jours actif · ${m[1]}j ${m[2]}h restants avant le 8e jour.`,
        ja: `7日間無料トライアル有効 · 8日目の課金開始まで残り ${m[1]}日 ${m[2]}時間です。`,
        th: `กำลังทดลองใช้ฟรี 7 วัน · เหลืออีก ${m[1]} วัน ${m[2]} ชั่วโมงก่อนเริ่มรอบบิลวันที่ 8`,
        vi: `Đang dùng thử miễn phí 7 ngày · Còn ${m[1]} ngày ${m[2]} giờ trước khi tính phí ngày thứ 8.`,
      })[l],
  },
  {
    pattern: /^Open (.+)$/,
    render: (m, l) =>
      ({
        es: `Abrir ${m[1]}`,
        fr: `Ouvrir ${m[1]}`,
        ja: `${m[1]} を開く`,
        th: `เปิด ${m[1]}`,
        vi: `Mở ${m[1]}`,
      })[l],
  },
  {
    pattern: /^Launch (.+) in 4 Guided Steps$/,
    render: (m, l) =>
      ({
        es: `Configura ${m[1]} en 4 pasos guiados`,
        fr: `Lancez ${m[1]} en 4 étapes guidées`,
        ja: `4つのステップで ${m[1]} の計測を開始`,
        th: `เริ่มต้นใช้งาน ${m[1]} ใน 4 ขั้นตอน`,
        vi: `Triển khai ${m[1]} trong 4 bước hướng dẫn`,
      })[l],
  },
  {
    pattern: /^Download Desktop Agent \(v([\d.]+)\)$/,
    render: (m, l) =>
      ({
        es: `Descargar agente de escritorio (v${m[1]})`,
        fr: `Télécharger l'agent bureau (v${m[1]})`,
        ja: `デスクトップ版をダウンロード (v${m[1]})`,
        th: `ดาวน์โหลดแอปคอมพิวเตอร์ (v${m[1]})`,
        vi: `Tải ứng dụng máy tính (v${m[1]})`,
      })[l],
  },
];

const EXPANSION_INDEX: Record<GlobalExpansionLang, number> = {
  es: 0,
  fr: 1,
  ja: 2,
  th: 3,
  vi: 4,
};

/**
 * Resolves localized text across all 8 supported languages while preserving
 * 100% compatibility with `tx(en, zhCN, zhTW, overrides?)`.
 */
export function translateAppString(
  lang: AppLang,
  en: string,
  zhCN: string,
  zhTW: string,
  overrides?: Partial<Record<AppLang, string>>
): string {
  if (overrides && overrides[lang]) {
    return overrides[lang] as string;
  }
  if (lang === "en") return en;
  if (lang === "zh-CN") return zhCN;
  if (lang === "zh-TW") return zhTW;

  const tuple = GLOBAL_PHRASE_CATALOG[en];
  if (tuple) {
    return tuple[EXPANSION_INDEX[lang]];
  }

  for (const rule of DYNAMIC_PHRASE_RULES) {
    const m = en.match(rule.pattern);
    if (m) {
      return rule.render(m, lang);
    }
  }

  return en;
}

export function getLocaleCatalogDiagnostics() {
  return {
    version: LOCALE_CATALOG_VERSION,
    updatedAt: LOCALE_UPDATED_AT,
    supportedLanguages: LANGUAGE_OPTIONS.map((o) => o.id),
    staticPhraseCount: Object.keys(GLOBAL_PHRASE_CATALOG).length,
    dynamicPatternCount: DYNAMIC_PHRASE_RULES.length,
  };
}
