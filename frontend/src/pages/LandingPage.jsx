import React, { useEffect, useState } from "react";
import { apiGet } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { writeCachedBrand } from "../lib/brandCache";
import PublicShell from "../components/PublicShell";
import CmsBlockRenderer from "../components/CmsBlockRenderer";

export default function LandingPage() {
  const { lang } = useI18n();
  const [overview, setOverview] = useState(null);
  const [cms, setCms] = useState(null);

  useEffect(() => {
    apiGet("/public/overview")
      .then((res) => {
        setOverview(res);
        if (res?.exchange) writeCachedBrand(res.exchange);
      })
      .catch(() => {});
    apiGet("/public/cms/bootstrap")
      .then(setCms)
      .catch(() => {});
  }, []);

  const layout = cms?.homepage?.layout || [];
  const design = cms?.design || {};

  return (
    <PublicShell exchangeOverride={overview?.exchange || null} cmsOverride={cms}>
      {({ me }) => (
        <div className="bg-white text-slate-900">
          {layout.length === 0 ? (
            <div className="min-h-[420px] flex items-center justify-center text-xs text-slate-500">
              Loading exchange portal...
            </div>
          ) : (
            <CmsBlockRenderer
              layout={layout}
              design={design}
              lang={lang}
              overview={overview}
              me={me}
            />
          )}
        </div>
      )}
    </PublicShell>
  );
}
