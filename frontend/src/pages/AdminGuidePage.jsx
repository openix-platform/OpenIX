import React from "react";
import { useOutletContext } from "react-router-dom";
import { BookOpen, Lock } from "lucide-react";
import { useI18n } from "../lib/i18n";

export default function AdminGuidePage() {
  const { me } = useOutletContext() || {};
  const { lang } = useI18n();

  if (!me || me.role !== "admin") {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-8 text-center text-xs space-y-2">
        <Lock className="h-7 w-7 text-amber-600 mx-auto" />
        <div className="font-bold text-slate-900">Administrator Access Only</div>
        <p className="text-slate-600">This operational manual is restricted to signed-in exchange administrators.</p>
      </div>
    );
  }

  const isTr = lang === "tr";
  const sections = isTr ? [
    { t: "1. İlk Kurulum & Marka Kimliği", b: "Kurulum sihirbazı üzerinden yönetici hesabınızı, IXP ASN numaranızı, ülke/şehir bilginizi ve tema düzeninizi belirleyin. Ayarlar > Tema & Logo sekmesinden Light ve Dark mod için ayrı özel logolar yükleyebilir, MANRS ve Euro-IX üyelik rozetlerini aktif edebilirsiniz." },
    { t: "2. Switch Bağlantısı & Canlı Trafik Toplama", b: "Switch & Portlar sayfasından MikroTik RouterOS (SSH / REST API) veya SNMP v2c cihazlarınızı ekleyin. 'Bağlantıyı Test Et' ile doğruladıktan sonra arka plan servisi her 60 saniyede bir gerçek port sayaçlarını SQLite zaman serisi tablosuna kaydeder." },
    { t: "3. PeeringDB OAuth2, Üye İçe Aktarma & Multi-ASN", b: "Ayarlar > 2FA & PeeringDB sekmesine PeeringDB Client ID/Secret bilgilerinizi girerek üyelerin yalnızca PeeringDB ile doğrulanmış şekilde kayıt olmasını sağlayabilirsiniz. Üyeler Profil ekranından birden fazla ASN ekleyip aralarında geçiş yapabilir." },
    { t: "4. E-posta / MailTransit / SMTP & Toplu Bildirim", b: "MailTransit API, MailTransit SMTP, Normal SMTP, Google SMTP veya Amazon SES seçin. Toplu E-posta / Duyuru bölümünden tüm üyelere veya özel adreslere şablonlu, Önizleme -> Gönder akışıyla spam-uyumlu bildirim gönderin." },
    { t: "5. Güvenlik, Flood Rate Limiting & 1 Saatlik CAPTCHA", b: "Flood koruması varsayılan olarak aktiftir. Aşırı istek gönderen IP adresleri otomatik olarak 1 saat boyunca CAPTCHA doğrulama moduna alınır. Login CAPTCHA ve Zorunlu Google 2FA politikası Ayarlar'dan tek tıkla yönetilir." },
    { t: "6. Duyurular, Canlı Destek (Ticket) & Yapay Zeka Raporları", b: "Duyuruları tüm sayfalarda veya seçili sayfalarda yayınlayın. Destek Talepleri sayfasından üyelerle anlık yazışın. Yapay Zeka sekmesine OpenAI/uyumlu API anahtarınızı bağlayarak tek tıkla operasyon raporu ve duyuru taslağı üretin." },
  ] : [
    { t: "1. Initial Setup & Exchange Branding", b: "Configure your administrator account, ASN, Country/City, and 4-theme layout during setup. Upload separate Light and Dark logos under Settings > Theme & Logo and enable MANRS / Euro-IX shimmer footer badges." },
    { t: "2. Physical Switch Telemetry & Live Graphs", b: "Connect MikroTik RouterOS (SSH/REST) or SNMP v2c switches under Switches & Ports. Once verified, the 60-second background poller stores genuine interface counters and calculates 95th percentile metrics." },
    { t: "3. PeeringDB OAuth2, Member Sync & Multi-ASN", b: "Enter your PeeringDB OAuth Client ID and Secret under Settings > 2FA & PeeringDB to enforce verified PeeringDB onboarding. Operators can manage multiple ASNs and switch active ASN from their Profile." },
    { t: "4. MailTransit / SMTP Integrations & Bulk Broadcast", b: "Select MailTransit API, MailTransit SMTP, Standard SMTP, Google SMTP, or Amazon SES. Use Broadcast (Preview -> Send) to send theme-matched, spam-safe emails to all members or selected recipients." },
    { t: "5. Adaptive Flood Protection & 1-Hour CAPTCHA Lock", b: "Flood rate limiting is enabled by default. Excessive request bursts automatically lock the source IP into a 1-hour CAPTCHA challenge mode. Login CAPTCHA and Mandatory Google 2FA can be toggled anytime." },
    { t: "6. Announcements, Live Tickets & AI Reports", b: "Target announcements to specific pages or all pages. Respond to member tickets in real time with ASN context. Connect an OpenAI-compatible API key under Settings to draft announcements and operational reports." },
  ];

  return (
    <div className="space-y-5 text-xs">
      <div className="flex items-center gap-2.5">
        <BookOpen className="h-5 w-5 text-sky-600" />
        <div>
          <h1 className="text-xl font-bold text-slate-900">{isTr ? "OpenIX Yönetici Kullanım Kılavuzu" : "OpenIX Administrator Manual"}</h1>
          <p className="text-xs text-slate-500">{isTr ? "Yalnızca yönetici yetkisine sahip hesaplar tarafından görüntülenebilir." : "Visible exclusively to exchange administrators."}</p>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {sections.map((s) => (
          <div key={s.t} className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
            <h2 className="font-bold text-sm text-slate-900">{s.t}</h2>
            <p className="text-slate-600 leading-relaxed">{s.b}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
