import { ArrowUpRight, Check, Copy } from 'lucide-react';
import { formatLastUpdated, localeText } from './ui-shared.jsx';
import { useEffect, useState } from 'react';

export function ClientPortal({ projectId, token }) {
  const text = {
    securePortal: localeText('SECURE CLIENT PORTAL', 'PORTAL SEGURO DEL CLIENTE'), linkUnavailable: localeText('Link unavailable', 'Enlace no disponible'), incompleteLink: localeText('This client portal link is incomplete. Ask the project owner for a new secure link.', 'Este enlace del portal del cliente está incompleto. Pide al responsable del proyecto un enlace seguro nuevo.'), couldNotOpen: localeText('This client portal could not be opened.', 'No se pudo abrir este portal del cliente.'), loading: localeText('Loading project update…', 'Cargando la actualización del proyecto…'), clientUpdate: localeText('Client project update', 'Actualización del proyecto para el cliente'), inProgress: localeText('In progress', 'En curso'), project: localeText('PROJECT', 'PROYECTO'), fallbackSummary: localeText('Your project is moving forward. This page shows the latest approved progress from the team.', 'Tu proyecto está avanzando. Esta página muestra el progreso aprobado más reciente del equipo.'), milestones: localeText('Project Milestones', 'Hitos del proyecto'), cloudSetup: localeText('Cloud & 1-Click Setup', 'Nube y configuración en 1 clic'), overallProgress: localeText('Overall progress', 'Progreso general'), milestonesCompleted: localeText('{completed} of {total} milestones completed', '{completed} de {total} hitos completados'), currentMilestones: localeText('CURRENT MILESTONES', 'HITOS ACTUALES'), emptyMilestones: localeText('Milestones will appear here as the project plan is updated.', 'Los hitos aparecerán aquí cuando se actualice el plan del proyecto.'), nextMilestone: localeText('NEXT MILESTONE', 'SIGUIENTE HITO'), nextFallback: localeText('Continue the next approved phase', 'Continuar la siguiente fase aprobada'), verifiedUpdate: localeText('The team will update this portal as verified work is completed.', 'El equipo actualizará este portal a medida que se complete el trabajo verificado.'), openLive: localeText('Open live project', 'Abrir proyecto en vivo'), oneClickModel: localeText('MODEL 2 · ONE-CLICK DEPLOYMENT', 'MODELO 2 · DESPLIEGUE EN 1 CLIC'), deployCloud: localeText('Deploy to Your Cloud Accounts in 1 Click', 'Publica en tus cuentas cloud en 1 clic'), ownership: localeText('You maintain 100% legal ownership and direct billing of your infrastructure. Click below to automatically provision hosting and database into your personal or company accounts.', 'Mantienes el 100% de la propiedad legal y la facturación directa de tu infraestructura. Haz clic abajo para aprovisionar alojamiento y base de datos en tus cuentas personales o de empresa.'), vercelHosting: localeText('Vercel Production Hosting', 'Alojamiento de producción en Vercel'), vercelDetail: localeText('1-Click clone & deployment directly into your Vercel account with instant global CDN and custom domains.', 'Clonación y despliegue en 1 clic directamente en tu cuenta de Vercel, con CDN global instantánea y dominios personalizados.'), deployVercel: localeText('Deploy to Vercel (1-Click)', 'Publicar en Vercel (1 clic)'), supabaseDatabase: localeText('Supabase Cloud Database', 'Base de datos cloud de Supabase'), supabaseDetail: localeText('Provision your dedicated Postgres database, authentication, and secure storage in Supabase\'s official cloud.', 'Aprovisiona tu base de datos Postgres dedicada, autenticación y almacenamiento seguro en la nube oficial de Supabase.'), createSupabase: localeText('Create Supabase Project (1-Click)', 'Crear proyecto Supabase (1 clic)'), guidedModel: localeText('MODEL 1 · GUIDED DELEGATION', 'MODELO 1 · DELEGACIÓN GUIADA'), connectAccounts: localeText('Connect Your Accounts to the Engineering Team', 'Conecta tus cuentas al equipo de ingeniería'), accountSteps: localeText('Follow these simple steps so Orbit agents and our developers can manage database migrations and health checks securely without seeing your personal password.', 'Sigue estos pasos sencillos para que los agentes de Orbit y nuestro equipo puedan gestionar migraciones y revisiones de estado de forma segura sin ver tu contraseña personal.'), createSupabaseStep: localeText('Create or open your Supabase project', 'Crea o abre tu proyecto de Supabase'), createSupabaseDetail: localeText('Use the 1-Click button above or navigate to your Supabase dashboard to create your production project.', 'Usa el botón de 1 clic de arriba o abre tu panel de Supabase para crear el proyecto de producción.'), inviteTeam: localeText('Invite the engineering team as a Collaborator', 'Invita al equipo de ingeniería como colaborador'), inviteDetail: localeText('In your Supabase project, go to Project Settings > Members and invite our technical team email with Developer access:', 'En tu proyecto de Supabase, abre Project Settings > Members e invita el correo de nuestro equipo técnico con acceso Developer:'), copied: localeText('Copied', 'Copiado'), copyEmail: localeText('Copy email', 'Copiar correo'), linkReference: localeText('Link Project Reference or Confirm Invitation', 'Vincula la referencia del proyecto o confirma la invitación'), referenceDetail: localeText('Enter your Supabase Project Reference (e.g. https://xyzcompany.supabase.co or ID xyzcompany) so Orbit can link migrations:', 'Escribe la referencia de tu proyecto de Supabase (por ejemplo, https://xyzcompany.supabase.co o el ID xyzcompany) para que Orbit pueda vincular las migraciones:'), referencePlaceholder: localeText('e.g. abcdefghijklmno or https://app.supabase.co', 'p. ej. abcdefghijklmno o https://app.supabase.co'), invitationSent: localeText('I have sent the collaborator invitation to the engineering team', 'He enviado la invitación de colaborador al equipo de ingeniería'), saving: localeText('Saving…', 'Guardando…'), saveInfrastructure: localeText('Save & Confirm Infrastructure', 'Guardar y confirmar infraestructura'), saved: localeText('Saved! The engineering team and Orbit have been notified.', '¡Guardado! El equipo de ingeniería y Orbit han sido notificados.'), readOnly: localeText('Read-only · Shared securely by Orbit', 'Solo lectura · Compartido de forma segura por Orbit')
  };
  const [project, setProject] = useState(null);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('overview');
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [supabaseRef, setSupabaseRef] = useState('');
  const [invited, setInvited] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    if (!token) {
      setError(text.incompleteLink);
      return () => { active = false; };
    }
    fetch(`/api/share/${encodeURIComponent(projectId)}?token=${encodeURIComponent(token)}`)
      .then(async response => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || text.couldNotOpen);
        return body;
      })
      .then(body => {
        if (active) {
          setProject(body);
          if (body.infra) {
            setSupabaseRef(body.infra.supabaseRef || '');
            setInvited(Boolean(body.infra.invited));
          }
        }
      })
      .catch(reason => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [projectId, token, text.couldNotOpen, text.incompleteLink]);

  const saveInfra = async e => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/share/${encodeURIComponent(projectId)}/infra?token=${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ supabaseRef, invited })
      });
      if (res.ok) {
        const data = await res.json();
        setProject(current => ({ ...current, infra: data.infra }));
        setSavedNotice(true);
        setTimeout(() => setSavedNotice(false), 5000);
      }
    } catch {}
    setSaving(false);
  };

  const copyEmail = async () => {
    if (!project?.inviteEmail) return;
    await navigator.clipboard.writeText(project.inviteEmail);
    setCopiedEmail(true);
    setTimeout(() => setCopiedEmail(false), 3000);
  };

  if (error) return <main className="client-portal-shell"><section className="client-portal-error"><div className="client-orbit-mark">O</div><p className="eyebrow">{text.securePortal}</p><h1>{text.linkUnavailable}</h1><p>{error}</p></section></main>;
  if (!project) return <main className="client-portal-shell"><section className="client-portal-loading"><div className="client-orbit-mark">O</div><p>{text.loading}</p></section></main>;

  const progress = Math.max(0, Math.min(100, Number(project.progress) || 0));
  const tasks = project.tasksSummary || [];
  const completed = tasks.filter(task => task.completed).length;

  const vercelDeployUrl = project.githubRepo
    ? `https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2F${encodeURIComponent(project.githubRepo)}&project-name=${encodeURIComponent(project.id)}`
    : 'https://vercel.com/new';
  const supabaseNewProjectUrl = `https://supabase.com/dashboard/new?name=${encodeURIComponent(project.name)}`;

  return <main className="client-portal-shell">
    <section className="client-portal-card">
      <header className="client-portal-header">
        <div className="client-portal-brand"><div className="client-orbit-mark">O</div><div><strong>Orbit</strong><span>{text.clientUpdate}</span></div></div>
        <span className="client-portal-status">{project.status || text.inProgress}</span>
      </header>
      <div className="client-portal-hero">
        <p className="eyebrow">{project.kind || text.project}</p>
        <h1>{project.name}</h1>
        <p>{project.summary || text.fallbackSummary}</p>
      </div>

      <nav className="client-tabs">
        <button
          type="button"
          className={activeTab === 'overview' ? 'client-tab-btn active' : 'client-tab-btn'}
          onClick={() => setActiveTab('overview')}
        >
          {text.milestones} ({progress}%)
        </button>
        <button
          type="button"
          className={activeTab === 'infrastructure' ? 'client-tab-btn active' : 'client-tab-btn'}
          onClick={() => setActiveTab('infrastructure')}
        >
          {text.cloudSetup} {project.infra?.status === 'configured' && '✓'}
        </button>
      </nav>

      {activeTab === 'overview' ? (
        <>
          <section className="client-progress-panel">
            <div><span>{text.overallProgress}</span><strong>{progress}%</strong></div>
            <div className="client-progress-track"><i style={{ width: `${progress}%` }}/></div>
            <small>{text.milestonesCompleted.replace('{completed}', completed).replace('{total}', tasks.length)}</small>
          </section>
          <div className="client-portal-grid">
            <section className="client-portal-section">
              <p className="eyebrow">{text.currentMilestones}</p>
              <div className="client-task-list">
                {tasks.length ? tasks.map((task, index) => <div className={task.completed ? 'complete' : ''} key={`${task.title}-${index}`}><span>{task.completed ? <Check size={14}/> : index + 1}</span><p>{task.title}</p></div>) : <p className="client-empty">{text.emptyMilestones}</p>}
              </div>
            </section>
            <aside className="client-next-card">
              <p className="eyebrow">{text.nextMilestone}</p>
              <h2>{project.nextMilestone || text.nextFallback}</h2>
              <p>{text.verifiedUpdate}</p>
              {project.deployedUrl && <a href={project.deployedUrl} target="_blank" rel="noreferrer">{text.openLive} <ArrowUpRight size={15}/></a>}
            </aside>
          </div>
        </>
      ) : (
        <div className="client-infra-grid">
          <section className="client-1click-section">
            <p className="eyebrow">{text.oneClickModel}</p>
            <h3>{text.deployCloud}</h3>
            <p className="client-section-subtitle">
              {text.ownership}
            </p>

            <div className="client-deploy-cards">
              <div className="client-deploy-card vercel">
                <div className="deploy-card-header">
                  <div className="deploy-brand-icon">▲</div>
                  <div>
                    <h4>{text.vercelHosting}</h4>
                    <p>{text.vercelDetail}</p>
                  </div>
                </div>
                <a href={vercelDeployUrl} target="_blank" rel="noreferrer" className="deploy-1click-btn">
                  {text.deployVercel} <ArrowUpRight size={14}/>
                </a>
              </div>

              <div className="client-deploy-card supabase">
                <div className="deploy-card-header">
                  <div className="deploy-brand-icon">⚡</div>
                  <div>
                    <h4>{text.supabaseDatabase}</h4>
                    <p>{text.supabaseDetail}</p>
                  </div>
                </div>
                <a href={supabaseNewProjectUrl} target="_blank" rel="noreferrer" className="deploy-1click-btn">
                  {text.createSupabase} <ArrowUpRight size={14}/>
                </a>
              </div>
            </div>
          </section>

          <section className="client-guide-section">
            <p className="eyebrow">{text.guidedModel}</p>
            <h3>{text.connectAccounts}</h3>
            <p className="client-section-subtitle">
              {text.accountSteps}
            </p>

            <div className="client-steps-card">
              <div className="client-step-row">
                <div className="step-number">1</div>
                <div className="step-content">
                  <h4>{text.createSupabaseStep}</h4>
                  <p>{text.createSupabaseDetail}</p>
                </div>
              </div>

              <div className="client-step-row">
                <div className="step-number">2</div>
                <div className="step-content">
                  <h4>{text.inviteTeam}</h4>
                  <p>{text.inviteDetail}</p>
                  <div className="step-copy-box">
                    <span>{project.inviteEmail || 'engineering@orbit.local'}</span>
                    <button type="button" className="step-copy-btn" onClick={copyEmail}>
                      {copiedEmail ? <Check size={12}/> : <Copy size={12}/>}
                      {copiedEmail ? text.copied : text.copyEmail}
                    </button>
                  </div>
                </div>
              </div>

              <div className="client-step-row">
                <div className="step-number">3</div>
                <div className="step-content">
                  <h4>{text.linkReference}</h4>
                  <p>{text.referenceDetail}</p>

                  <form className="client-infra-form" onSubmit={saveInfra}>
                    <input
                      type="text"
                      value={supabaseRef}
                      onChange={e => setSupabaseRef(e.target.value)}
                      placeholder={text.referencePlaceholder}
                    />
                    <label className="client-checkbox-label">
                      <input
                        type="checkbox"
                        checked={invited}
                        onChange={e => setInvited(e.target.checked)}
                      />
                      {text.invitationSent}
                    </label>
                    <button type="submit" className="client-infra-save-btn" disabled={saving}>
                      {saving ? text.saving : text.saveInfrastructure} <Check size={13}/>
                    </button>
                    {savedNotice && (
                      <div className="infra-success-notice">
                        <Check size={14}/> {text.saved}
                      </div>
                    )}
                  </form>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      <footer className="client-portal-footer"><span>{text.readOnly}</span><span>{formatLastUpdated(project.lastUpdatedAt || project.sharedAt)}</span></footer>
    </section>
  </main>;
}
