/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { AdminPage } from './pages/AdminPage';
import { RefundPolicyPage } from './pages/RefundPolicyPage';
import { StorefrontPage } from './pages/StorefrontPage';

function getNormalizedPath() {
  return window.location.pathname.replace(/\/$/, '') || '/';
}

export default function App() {
  const [pathname, setPathname] = useState(getNormalizedPath);

  useEffect(() => {
    const onPopState = () => setPathname(getNormalizedPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function navigate(path: string) {
    const normalized = path.replace(/\/$/, '') || '/';
    if (normalized !== pathname) {
      window.history.pushState({}, '', normalized);
      setPathname(normalized);
      window.scrollTo(0, 0);
    }
  }

  if (pathname === '/admin') {
    return <AdminPage onNavigate={navigate} />;
  }

  if (pathname === '/refund-policy') {
    return <RefundPolicyPage onNavigate={navigate} />;
  }

  return <StorefrontPage onNavigate={navigate} />;
}
