import { ShoppingCart, ArrowLeftRight, CalendarDays, ChartNoAxesCombined, ChartPie, ChevronRight, CircleHelp, Compass, ContactRound, HardDrive, Menu, ShieldCheck, UserRound, X } from 'lucide-react';
import { Fragment, useState } from 'react';

export default function AppShell({ children, page, profile, catalogSource, cartCount=0, portfolioCount = 0, onNavigate, onHelp, personaConfirmed = false, onDataSettings, storageError = null }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const allowed = { profile: true, persona: Boolean(profile), discover: Boolean(personaConfirmed), cart:true, rebalance:true, checkins:true, portfolio: true };
  const steps = [
    { page: 'profile', label: 'Details', complete: Boolean(profile) },
    { page: 'persona', label: 'Persona', complete: Boolean(personaConfirmed) },
    { page: 'discover', label: 'Discover', complete: cartCount > 0 || portfolioCount > 0 },
    { page: 'cart', label: 'Cart', complete: portfolioCount > 0 && cartCount === 0 },
    { page: 'portfolio', label: 'Portfolio', complete: false },
  ];
  const navigate = (next) => {
    if (!allowed[next]) return;
    onNavigate(next);
    setMenuOpen(false);
  };
  const openDataSettings = () => {
    setMenuOpen(false);
    onDataSettings?.();
  };
  const openHelp = () => {
    setMenuOpen(false);
    onHelp?.();
  };
  return <div className="app-shell">
    <aside className={`sidebar${menuOpen ? ' sidebar-open' : ''}`}>
      <a href="#" className="brand" aria-label="Niveshmitra home" onClick={(event) => { event.preventDefault(); navigate(personaConfirmed ? 'discover' : profile ? 'persona' : 'profile'); }}><img className="niveshmitra-symbol" src="/niveshmitra-mark.svg" alt=""/><span className="niveshmitra-wordmark">Niveshmitra</span></a>
      <button className="icon-button mobile-close" aria-label="Close menu" onClick={() => setMenuOpen(false)}><X size={20} /></button>
      <p className="nav-label">YOUR INVESTMENTS</p>
      <nav aria-label="Main navigation">
        <button className={`nav-item${page === 'profile' ? ' active' : ''}`} aria-current={page === 'profile' ? 'page' : undefined} onClick={() => navigate('profile')}><UserRound size={20} /><span>Your profile</span>{profile && <span className="nav-complete" aria-label="Profile completed" />}</button>
        <button className={`nav-item${page === 'persona' ? ' active' : ''}`} aria-current={page === 'persona' ? 'page' : undefined} onClick={() => navigate('persona')} disabled={!allowed.persona}><ContactRound size={20} /><span>Your persona</span>{personaConfirmed && <span className="nav-complete" aria-label="Persona confirmed" />}</button>
        <button className={`nav-item${page === 'discover' ? ' active' : ''}`} aria-current={page === 'discover' ? 'page' : undefined} onClick={() => navigate('discover')} disabled={!allowed.discover}><Compass size={20} /><span>Discover funds</span></button>
        <button className={`nav-item${page === 'cart' ? ' active' : ''}`} aria-current={page === 'cart' ? 'page' : undefined} onClick={() => navigate('cart')}><ShoppingCart size={20}/><span>Your cart</span>{cartCount > 0 && <span className="nav-count">{cartCount}</span>}</button>
        <button className={`nav-item${page === 'portfolio' ? ' active' : ''}`} aria-current={page === 'portfolio' ? 'page' : undefined} onClick={() => navigate('portfolio')}><ChartPie size={20} /><span>Your portfolio</span>{portfolioCount > 0 && <span className="nav-count">{portfolioCount}</span>}</button>
        <button className={`nav-item${page === 'checkins' ? ' active' : ''}`} aria-current={page === 'checkins' ? 'page' : undefined} onClick={() => navigate('checkins')}><CalendarDays size={20}/><span>Regular check-ins</span></button>
        <button className={`nav-item${page === 'rebalance' ? ' active' : ''}`} aria-current={page === 'rebalance' ? 'page' : undefined} onClick={() => navigate('rebalance')}><ArrowLeftRight size={20}/><span>Review & rebalance</span></button>
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-message"><span className="sidebar-message-icon"><ShieldCheck size={22} /></span><h3>A little clarity.<br />A confident next step.</h3><p>Understand your options before you invest.</p></div>
        <button className="nav-item help-nav" onClick={openHelp}><CircleHelp size={19} /><span>How it works</span></button>
        <button className="nav-item help-nav" onClick={openDataSettings}><HardDrive size={19} /><span>Local data</span></button>
        <div className="powered">{catalogSource === 'Fictional demo catalog' ? <>SAMPLE DATA <strong>Demo catalog</strong></> : <>FUND DATA <strong>{catalogSource || 'Local catalog'}</strong></>}</div>
      </div>
    </aside>
    {menuOpen && <button className="menu-scrim" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}
    <div className="workspace">
      <header className="topbar">
        <div className="breadcrumb"><button className="icon-button mobile-menu" aria-label="Open menu" onClick={() => setMenuOpen(true)}><Menu size={22} /></button><span>Investments</span><ChevronRight size={14} /><strong>Mutual funds</strong></div>
        <div className="topbar-right"><button className="header-cart" aria-label={`Open cart, ${cartCount} funds`} onClick={()=>navigate('cart')}><ShoppingCart size={18}/><span>{cartCount}</span></button>
          <span className="preview-label"><span />{storageError ? 'Session only' : 'Saved on this device'}</span>
          <button className="icon-button" aria-label="Manage local data" title="Manage local data" onClick={openDataSettings}><HardDrive size={18} /></button>
          <button className="avatar" aria-label="Edit your profile" onClick={() => navigate('profile')}>{profile?.name?.slice(0, 1).toUpperCase() || <UserRound size={18} />}</button>
        </div>
      </header>
      <main className="main-content">
        <div className="journey" aria-label="Your progress">
          {steps.map((step, index) => (
            <Fragment key={step.page}>
              {index > 0 && <i aria-hidden="true" />}
              <button type="button" className={page === step.page ? 'current' : step.complete ? 'complete' : ''} aria-current={page === step.page ? 'step' : undefined} disabled={!allowed[step.page]} onClick={() => navigate(step.page)}><b aria-hidden="true">{step.complete ? '✓' : index + 1}</b>{step.label}</button>
            </Fragment>
          ))}
        </div>
        {children}
      </main>
      <footer className="app-footer"><span><ChartNoAxesCombined size={14} />Made for a thoughtful first step.</span><span>Explore, understand, then decide.</span></footer>
    </div>
  </div>;
}
