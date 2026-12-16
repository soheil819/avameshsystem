export function wantsNetworkVisual(input: string): boolean {
  const clean = input.normalize("NFKC").toLowerCase().replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/[ً-ٰٟـ\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  if (!clean) return false;
  const text = " " + clean + " ";
  if (/ (?:حذف|بازسازی|ریبوت|ریست|ریستارت|بساز|تغییر|پاک|ایجاد|اعمال|نصب|فعال کن|غیرفعال کن|قطع کن|دوباره وصل کن|delete|remove|rebuild|create|restart|install|apply|configure|disable|enable|disconnect|connect to) /u.test(text)) return false;
  if (/ (?:نگو|نده|نفرست|نمیخوام|نمی خوام|بدون|نه به صورت|متنی فقط|فقط متنی|not|don t|without|text only|چطور|چجوری|چگونه|چطوری|آموزش|how to|tutorial|کد|ترافیک|مصرف|traffic|bandwidth|usage|لوگو|پوستر|logo|poster) /u.test(text)) return false;
  const graphic = / (?:گرافیک(?:ی|یش)?|گراف|نمودار(?:ی|ش)?|تصویری(?:ش)?|چارت|دیاگرام|نقشه|ویژوال|visual(?:ly|ization|ise|ize)?|charts?|graphs?|diagrams?|maps?|topology) /u.test(text);
  if (!graphic) return false;
  const statusOrNetwork = / (?:وضعیت(?:ش|شون|مون)?|سلامت|خلاصه|شبکه(?:م|مون|مان)?|مش|مِش|تونل(?:ها|های|امون|مون)?|تانل(?:ها|های)?|نود(?:ها|های)?|گره(?:ها|های)?|سرور(?:ها|های)?|لینک(?:ها|های)?|status|health|summary|network|mesh|tunnels?|nodes?|servers?|links?) /u.test(text);
  if (statusOrNetwork) return true;
  const followup = clean.split(" ");
  return followup.length <= 9 && followup.every((word) => /^(?:لطفا|لطفاً|با|به|صورت|شکل|یه|یک|هم|اینو|این|اونو|اون|رو|را|همین|برام|برایم|واسم|تو|توی|داخل|چت|بده|بدین|نشون|نشان|ببینم|بفرست|بفرستش|کن|بکش|بکشین|نمایش|گرافیک(?:ی|یش)?|گراف|نمودار(?:ی|ش)?|تصویری(?:ش)?|چارت|دیاگرام|نقشه|ویژوال|show|display|as|a|the|with|me|it|in|please|visual(?:ly|ization|ise|ize)?|charts?|graphs?|diagrams?|maps?|topology)$/u.test(word));
}
