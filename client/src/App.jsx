import { useEffect, useState } from 'react'
import './App.css'

const API = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? 'https://tpms-pm9m.vercel.app/api' : '/api')

function Icon({ name, size = 18 }) {
  const paths = {
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    folder: '<path d="M3 7v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-7l-2-2H5a2 2 0 0 0-2 2Z"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    chat: '<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    calendar: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    arrow: '<path d="m9 18 6-6-6-6"/>',
    dots: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    logout: '<path d="M10 17l5-5-5-5"/><path d="M15 12H3"/><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/>',
  }
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: paths[name] || '' }} />
}

const roleLabels = {
  hr: 'Human Resources',
  project_lead: 'Project Lead',
  project_member: 'Project Member',
}

function statusLabel(status) {
  if (!status) return 'Pending'
  return status === 'in_progress' ? 'In progress' : status.charAt(0).toUpperCase() + status.slice(1)
}

function getSprintAssigneeNames(sprint, users) {
  if (Array.isArray(sprint.assignee_names) && sprint.assignee_names.length) {
    return sprint.assignee_names.join(', ')
  }
  if (!Array.isArray(sprint.assignee_ids)) return 'Unassigned'
  const names = sprint.assignee_ids
    .map(id => (users || []).find(member => member.id === id)?.name)
    .filter(Boolean)
  return names.length ? names.join(', ') : 'Unassigned'
}

export default function App() {
  const [token, setToken] = useState(localStorage.getItem('taskflow_token'))
  const [user, setUser] = useState(null)
  const [projects, setProjects] = useState([])
  const [users, setUsers] = useState([])
  const [selected, setSelected] = useState(null)
  const [chat, setChat] = useState([])
  const [authMode, setAuthMode] = useState('login')
  const [authError, setAuthError] = useState('')
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '', role: 'project_member' })
  const [projectModal, setProjectModal] = useState(false)
  const [editingProject, setEditingProject] = useState(null)
  const [projectForm, setProjectForm] = useState({ title: '', description: '', deadline: '', status: 'in_progress', member_ids: [] })
  const [sprintModal, setSprintModal] = useState(false)
  const [editingSprint, setEditingSprint] = useState(null)
  const [sprintForm, setSprintForm] = useState({ title: '', description: '', deadline: '', status: 'pending', assignee_ids: [] })
  const [chatMessage, setChatMessage] = useState('')
  const [search, setSearch] = useState('')

  async function api(path, options = {}) {
    const response = await fetch(`${API}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      throw new Error(body.detail || 'Request failed')
    }
    return response.json()
  }

  async function submitAuth(event) {
    event.preventDefault()
    setAuthError('')
    try {
      const path = authMode === 'login'
        ? '/auth/login'
        : authMode === 'register'
          ? '/auth/register'
          : '/auth/forgot-password'
      const body = authMode === 'login'
        ? { email: authForm.email, password: authForm.password }
        : authMode === 'register'
          ? authForm
          : { email: authForm.email, new_password: authForm.password }
      const response = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Authentication failed')
      if (authMode === 'forgot') {
        setAuthMode('login')
        setAuthError('')
        window.alert('Password reset successfully. You can now log in.')
        return
      }
      localStorage.setItem('taskflow_token', data.access_token)
      setToken(data.access_token)
    } catch (error) {
      setAuthError(error.message)
    }
  }

  async function loadProjects() {
    if (!token) return
    const [me, projectItems, userItems] = await Promise.all([api('/me'), api('/projects'), api('/users')])
    setUser(me)
    setProjects(projectItems)
    setUsers(userItems)
  }

  useEffect(() => {
    if (token) loadProjects().catch(() => { localStorage.removeItem('taskflow_token'); setToken(null) })
  }, [token])

  async function openProject(projectId) {
    const [detail, history] = await Promise.all([
      api(`/projects/${projectId}`),
      api(`/projects/${projectId}/chat`),
    ])
    setSelected(detail)
    setChat(history)
  }

  async function sendChat(event) {
    event.preventDefault()
    if (!chatMessage.trim()) return
    const message = await api(`/projects/${selected.project.id}/chat`, { method: 'POST', body: JSON.stringify({ message: chatMessage }) })
    setChat(items => [...items, message])
    setChatMessage('')
  }

  async function submitProject(event) {
    event.preventDefault()
    if (editingProject) {
      await api(`/projects/${editingProject.id}`, { method: 'PATCH', body: JSON.stringify(projectForm) })
      await openProject(editingProject.id)
    } else {
      await api('/projects', { method: 'POST', body: JSON.stringify(projectForm) })
    }
    setProjectModal(false)
    setEditingProject(null)
    setProjectForm({ title: '', description: '', deadline: '', status: 'in_progress', member_ids: [] })
    await loadProjects()
  }

  function manageProject(project) {
    setEditingProject(project)
    setProjectForm({
      title: project.title,
      description: project.description || '',
      deadline: project.deadline || '',
      status: project.status,
      member_ids: project.member_ids || [],
    })
    setProjectModal(true)
  }

  async function updateProjectStatus(status) {
    await api(`/projects/${selected.project.id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
    await openProject(selected.project.id)
    await loadProjects()
  }

  async function submitSprint(event) {
    event.preventDefault()
    if (editingSprint) {
      await api(`/sprints/${editingSprint.id}`, { method: 'PATCH', body: JSON.stringify(sprintForm) })
    } else {
      await api(`/projects/${selected.project.id}/sprints`, { method: 'POST', body: JSON.stringify(sprintForm) })
    }
    setSprintModal(false)
    setEditingSprint(null)
    await openProject(selected.project.id)
  }

  async function updateSprintStatus(sprint, status) {
    await api(`/sprints/${sprint.id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
    await openProject(selected.project.id)
  }

  async function deleteSprint(sprintId) {
    if (!window.confirm('Delete this sprint?')) return
    await api(`/sprints/${sprintId}`, { method: 'DELETE' })
    await openProject(selected.project.id)
  }

  function logout() {
    localStorage.removeItem('taskflow_token')
    setToken(null)
    setUser(null)
    setProjects([])
    setSelected(null)
    setChat([])
  }

  function editSprint(sprint) {
    setEditingSprint(sprint)
    setSprintForm({
      title: sprint.title,
      description: sprint.description || '',
      deadline: sprint.deadline || '',
      status: sprint.status,
      assignee_ids: sprint.assignee_ids || [],
    })
    setSprintModal(true)
  }

  if (!token) {
    return (
      <main className="auth-page">
        <section className="auth-brand">
          <div className="brand-lockup"><div className="brand-mark"><span /></div><h1>TaskFlow</h1></div>
          <p>One workspace for HR, project leads, and delivery teams.</p>
        </section>
        <section className="auth-card">
          <div className="auth-card-inner">
            <div className="auth-tabs">
              <button className={authMode === 'login' ? 'active' : ''} onClick={() => setAuthMode('login')}>Log in</button>
              <button className={authMode === 'register' ? 'active' : ''} onClick={() => setAuthMode('register')}>Create account</button>
            </div>
            <h2>{authMode === 'login' ? 'Welcome back' : authMode === 'register' ? 'Create account' : 'Reset password'}</h2>
            <p className="muted">{authMode === 'forgot' ? 'Enter your account email and choose a new password.' : 'Choose the workspace role that matches your responsibility.'}</p>
            {authError && <div className="error-banner">{authError}</div>}
            <form onSubmit={submitAuth}>
              {authMode === 'register' && <label>Full name<input value={authForm.name} onChange={event => setAuthForm({ ...authForm, name: event.target.value })} required /></label>}
              {authMode === 'register' && <label>Role<select value={authForm.role} onChange={event => setAuthForm({ ...authForm, role: event.target.value })}><option value="hr">HR</option><option value="project_lead">Project Lead</option><option value="project_member">Project Member</option></select></label>}
              <label>Email address<input type="email" value={authForm.email} onChange={event => setAuthForm({ ...authForm, email: event.target.value })} required /></label>
              <label>{authMode === 'forgot' ? 'New password' : 'Password'}<input type="password" value={authForm.password} onChange={event => setAuthForm({ ...authForm, password: event.target.value })} minLength={6} required /></label>
              {authMode === 'login' && <button type="button" className="forgot-link" onClick={() => setAuthMode('forgot')}>Forgot password?</button>}
              {authMode === 'forgot' && <button type="button" className="forgot-link" onClick={() => setAuthMode('login')}>Back to login</button>}
              <button className="primary-button" type="submit">{authMode === 'login' ? 'Log in' : authMode === 'register' ? 'Create account' : 'Reset password'}</button>
            </form>
          </div>
        </section>
      </main>
    )
  }

  const filteredProjects = projects.filter(project =>
    (project.title || project.name || '').toLowerCase().includes(search.toLowerCase()),
  )

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand"><div className="brand-mark small"><span /></div><span>TaskFlow</span></div>
        <nav>
          <button className={!selected ? 'active' : ''} onClick={() => setSelected(null)}><Icon name="grid" />Projects</button>
          {selected && <button className="active" onClick={() => openProject(selected.project.id)}><Icon name="folder" />Roadmap</button>}
        </nav>
        <div className="sidebar-section">
          <div className="section-heading"><span>PROJECTS</span>{user?.role === 'project_lead' && <button onClick={() => setProjectModal(true)} title="Create project"><Icon name="plus" size={15} /></button>}</div>
          {projects.map(project => (
            <button key={project.id} className={selected?.project.id === project.id ? 'active project-nav' : 'project-nav'} onClick={() => openProject(project.id)}>
              <Icon name="folder" size={16} /><span>{project.title}</span>
            </button>
          ))}
        </div>
        <div className="sidebar-user">
          <div className="avatar">{user?.name?.slice(0, 1)}</div>
          <div><strong>{user?.name}</strong><span>{roleLabels[user?.role]}</span></div>
          <button className="logout-button" onClick={logout} title="Log out"><Icon name="logout" size={17} /><span>Logout</span></button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="search"><Icon name="search" size={17} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search projects..." /></div>
          <div className="topbar-actions">
            <button className="icon-button"><Icon name="bell" /></button>
            {user?.role === 'project_lead' && <button className="create-button" onClick={() => setProjectModal(true)}><Icon name="plus" size={16} />New project</button>}
            <button className="topbar-logout" onClick={logout}><Icon name="logout" size={16} /><span>Logout</span></button>
          </div>
        </header>

        <div className="page-content">
          {!selected ? (
            <>
              <div className="page-heading">
                <div><p className="eyebrow">{roleLabels[user?.role]}</p><h1>{user?.role === 'hr' ? 'All projects' : user?.role === 'project_lead' ? 'My projects' : 'Assigned projects'}</h1></div>
              </div>
              <div className="project-grid">
                {filteredProjects.map(project => (
                  <article className="project-card" key={project.id} onClick={() => openProject(project.id)}>
                    <div className="project-card-top"><span className={`project-status ${project.status}`}>{statusLabel(project.status)}</span><Icon name="dots" size={16} /></div>
                    <h2>{project.title || project.name || 'Untitled project'}</h2>
                    <p>{project.description || 'No project description yet.'}</p>
                    <div className="project-lead"><Icon name="users" size={14} /><span>Lead: {project.lead_name || 'Unassigned'}</span></div>
                    <div className="project-card-footer"><span><Icon name="calendar" size={14} />{project.deadline ? new Date(`${project.deadline}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'No deadline'}</span><Icon name="arrow" size={16} /></div>
                  </article>
                ))}
                {!filteredProjects.length && <div className="empty-state"><Icon name="folder" size={30} /><h2>No projects found</h2><p>{user?.role === 'project_lead' ? 'Create a project to start building its roadmap.' : 'You are not assigned to a project yet.'}</p></div>}
              </div>
            </>
          ) : (
            <ProjectDetail
              detail={selected}
              chat={chat}
              chatMessage={chatMessage}
              setChatMessage={setChatMessage}
              sendChat={sendChat}
              user={user}
              openSprintModal={() => { setEditingSprint(null); setSprintForm({ title: '', description: '', deadline: '', status: 'pending', assignee_ids: [] }); setSprintModal(true) }}
              editSprint={editSprint}
              deleteSprint={deleteSprint}
              updateSprintStatus={updateSprintStatus}
              updateProjectStatus={updateProjectStatus}
              manageProject={manageProject}
              users={users}
            />
          )}
        </div>
      </main>

      {projectModal && (
        <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setProjectModal(false) }}>
          <form className="task-modal" onSubmit={submitProject}>
            <div className="modal-heading"><h2>{editingProject ? 'Manage project' : 'Create project'}</h2><button type="button" onClick={() => setProjectModal(false)}>×</button></div>
            <label>Project title<input value={projectForm.title} onChange={event => setProjectForm({ ...projectForm, title: event.target.value })} required /></label>
            <label>Description<textarea value={projectForm.description} onChange={event => setProjectForm({ ...projectForm, description: event.target.value })} /></label>
            <div className="form-row">
              <label>Deadline<input type="date" value={projectForm.deadline} onChange={event => setProjectForm({ ...projectForm, deadline: event.target.value })} /></label>
              <label>Status<select value={projectForm.status} onChange={event => setProjectForm({ ...projectForm, status: event.target.value })}><option value="pending">Pending</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select></label>
            </div>
            <fieldset className="member-picker">
              <legend>Project members</legend>
              {users.filter(item => item.role === 'project_member').map(member => (
                <label key={member.id}>
                  <input
                    type="checkbox"
                    checked={projectForm.member_ids.includes(member.id)}
                    onChange={event => setProjectForm({
                      ...projectForm,
                      member_ids: event.target.checked
                        ? [...projectForm.member_ids, member.id]
                        : projectForm.member_ids.filter(id => id !== member.id),
                    })}
                  />
                  <span>{member.name}</span>
                </label>
              ))}
              {!users.some(item => item.role === 'project_member') && <p>No project members available.</p>}
            </fieldset>
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setProjectModal(false)}>Cancel</button><button type="submit" className="primary-button">{editingProject ? 'Save changes' : 'Create project'}</button></div>
          </form>
        </div>
      )}

      {sprintModal && (
        <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setSprintModal(false) }}>
          <form className="task-modal" onSubmit={submitSprint}>
            <div className="modal-heading"><h2>{editingSprint ? 'Manage sprint' : 'Create sprint'}</h2><button type="button" onClick={() => setSprintModal(false)}>×</button></div>
            <label>Sprint title<input value={sprintForm.title} onChange={event => setSprintForm({ ...sprintForm, title: event.target.value })} required /></label>
            <label>Description<textarea value={sprintForm.description} onChange={event => setSprintForm({ ...sprintForm, description: event.target.value })} /></label>
            <div className="form-row">
              <label>Deadline<input type="date" value={sprintForm.deadline} onChange={event => setSprintForm({ ...sprintForm, deadline: event.target.value })} /></label>
              <label>Status<select value={sprintForm.status} onChange={event => setSprintForm({ ...sprintForm, status: event.target.value })}><option value="pending">Pending</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select></label>
            </div>
            <fieldset className="member-picker">
              <legend>Assigned sprint members</legend>
              {users.filter(item => item.role === 'project_member' || item.role === 'project_lead').map(member => (
                <label key={member.id}>
                  <input
                    type="checkbox"
                    checked={sprintForm.assignee_ids.includes(member.id)}
                    onChange={event => setSprintForm({
                      ...sprintForm,
                      assignee_ids: event.target.checked
                        ? [...sprintForm.assignee_ids, member.id]
                        : sprintForm.assignee_ids.filter(id => id !== member.id),
                    })}
                  />
                  <span>{member.name}</span>
                </label>
              ))}
              {!users.some(item => item.role === 'project_member') && <p>No project members available.</p>}
            </fieldset>
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setSprintModal(false)}>Cancel</button><button type="submit" className="primary-button">{editingSprint ? 'Save changes' : 'Create sprint'}</button></div>
          </form>
        </div>
      )}
    </div>
  )
}

function ProjectDetail({ detail, chat, chatMessage, setChatMessage, sendChat, user, users, openSprintModal, editSprint, deleteSprint, updateSprintStatus, updateProjectStatus, manageProject }) {
  const { project, sprints, members } = detail
  const visibleSprints = sprints
  const counts = {
    pending: sprints.filter(sprint => sprint.status === 'pending').length,
    in_progress: sprints.filter(sprint => sprint.status === 'in_progress').length,
    completed: sprints.filter(sprint => sprint.status === 'completed').length,
  }

  return (
    <div className="detail-layout">
      <section className="detail-main">
        <div className="project-detail-heading">
          <div><p className="eyebrow">PROJECT ROADMAP</p><h1>{project.title || project.name || 'Untitled project'}</h1><p className="project-description">{project.description || ''}</p><p className="project-lead-detail"><Icon name="users" size={14} />Project Lead: <strong>{project.lead_name || 'Unassigned'}</strong></p></div>
          {user.role === 'project_lead' && <div className="detail-actions"><select value={project.status} onChange={event => updateProjectStatus(event.target.value)}><option value="pending">Pending</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select><button className="secondary-button" onClick={() => manageProject(project)}>Manage project</button><button className="create-button" onClick={openSprintModal}><Icon name="plus" size={16} />Add sprint</button></div>}
        </div>

        <div className="roadmap-summary">
          <span><b>{sprints.length}</b>Total</span>
          <span className="pending"><b>{counts.pending}</b>Pending</span>
          <span className="progress"><b>{counts.in_progress}</b>In progress</span>
          <span className="done"><b>{counts.completed}</b>Completed</span>
        </div>

        <div className="roadmap">
          {visibleSprints.map((sprint, index) => (
            <article className={`sprint-card ${sprint.status}`} key={sprint.id}>
              <div className="sprint-index">{String(index + 1).padStart(2, '0')}</div>
              <div className="sprint-body">
                <div className="sprint-top"><h2>{sprint.title}</h2><span className={`sprint-status ${sprint.status}`}>{statusLabel(sprint.status)}</span></div>
                <p>{sprint.description || 'No sprint description.'}</p>
                <div className="sprint-meta">
                  <span><Icon name="calendar" size={14} />{sprint.deadline ? new Date(`${sprint.deadline}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'No deadline'}</span>
                  <span className="assignee-names"><Icon name="users" size={14} />{getSprintAssigneeNames(sprint, users)}</span>
                </div>
              </div>
              {(user.role === 'project_lead' || (user.role === 'project_member' && sprint.assignee_ids?.includes(user.id))) &&
                <div className="sprint-actions">
                  <select value={sprint.status} onChange={event => updateSprintStatus(sprint, event.target.value)}><option value="pending">Pending</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select>
                  {user.role === 'project_lead' && <><button onClick={() => editSprint(sprint)}>Manage</button><button className="delete" onClick={() => deleteSprint(sprint.id)}>Delete</button></>}
                </div>
              }
            </article>
          ))}
          {!visibleSprints.length && <div className="empty-state compact"><h2>No assigned sprints</h2><p>This project has no sprint assigned to you.</p></div>}
        </div>
      </section>

      <aside className="chat-panel">
        <div className="chat-heading"><div><Icon name="chat" /><h2>Team chat</h2></div><span>{members.length} members</span></div>
        <div className="chat-members">{members.slice(0, 5).map(member => <div className="chat-avatar" title={member.name} key={member.id}>{member.name.slice(0, 1)}</div>)}</div>
        <div className="chat-history">
          {chat.map(message => (
            <div className="chat-message" key={message.id}><div className="avatar small-avatar">{message.sender?.name?.slice(0, 1)}</div><div><strong>{message.sender?.name}</strong><p>{message.message}</p></div></div>
          ))}
          {!chat.length && <p className="chat-empty">Start the project conversation.</p>}
        </div>
        <form className="chat-form" onSubmit={sendChat}><input value={chatMessage} onChange={event => setChatMessage(event.target.value)} placeholder="Write a message..." /><button type="submit"><Icon name="arrow" size={16} /></button></form>
      </aside>
    </div>
  )
}
