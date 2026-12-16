import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { apiGet } from "../lib/api";
import { useI18n } from "../lib/i18n";
import PublicShell from "../components/PublicShell";
import CmsBlockRenderer from "../components/CmsBlockRenderer";

export default function CmsPublicPage() {
  const { slug = "" } = useParams();
  const { lang } = useI18n();
  const [cms, setCms] = useState(null);
  const [overview, setOverview] = useState(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    setNotFound(false);
    apiGet(`/public/cms/page/${encodeURIComponent(slug)}`)
      .then((res) => {
        setCms(res);
        if (res?.page?.seo_title || res?.page?.title) {
          document.title = res.page.seo_title || res.page.title;
        }
      })
      .catch(() => setNotFound(true));
    apiGet("/public/overview").then(setOverview).catch(() => {});
  }, [slug]);

  return (
    <PublicShell exchangeOverride={overview?.exchange || null} cmsOverride={cms}>
      {({ me }) =>
        notFound ? (
          <div className="max-w-xl mx-auto px-4 py-20 text-center space-y-4">
            <h1 className="text-2xl font-bold text-slate-900">Page Not Found</h1>
            <p className="text-xs text-slate-500">The requested page does not exist or is currently unpublished.</p>
            <Link to="/" className="inline-flex items-center rounded-md bg-emerald-700 px-4 py-2 text-xs font-semibold text-white">
              Back to Homepage
            </Link>
          </div>
        ) : !cms ? (
          <div className="py-20 text-center text-xs text-slate-500">Loading...</div>
        ) : (
          <CmsBlockRenderer
            layout={cms.page?.layout || []}
            design={cms.design || {}}
            lang={lang}
            overview={overview}
            me={me}
          />
        )
      }
    </PublicShell>
  );
}
