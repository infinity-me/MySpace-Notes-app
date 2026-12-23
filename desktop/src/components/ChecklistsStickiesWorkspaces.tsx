import React, { useMemo, useState } from 'react';
import {
  Archive,
  Check,
  ChevronDown,
  ChevronUp,
  Heart,
  Pin,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { ChecklistList, PriorityLevel, StickyNote } from '@shared/types/models';
import {
  deleteDesktopChecklist,
  deleteDesktopSticky,
  newId,
  saveDesktopChecklist,
  saveDesktopSticky,
} from '../desktopRepo';

const STICKY_COLORS = ['#FFF3B0', '#FCE4EC', '#E8F5E9', '#E3F2FD', '#F3E5F5', '#FFE0B2'];

export function ChecklistsWorkspace({
  checklists,
  onReload,
}: {
  checklists: ChecklistList[];
  onReload: () => Promise<void> | void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(checklists[0]?.id ?? null);
  const [searchLists, setSearchLists] = useState('');
  const [inListSearch, setInListSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'active' | 'completed' | 'pinned' | 'archived'>('all');
  const [sortMode, setSortMode] = useState<'updated' | 'alpha' | 'completion'>('updated');
  const [newListTitle, setNewListTitle] = useState('');
  const [newItemText, setNewItemText] = useState('');
  const [showItemOpts, setShowItemOpts] = useState(false);
  const [newItemPriority, setNewItemPriority] = useState<PriorityLevel>('medium');
  const [newItemDue, setNewItemDue] = useState('');
  const [confirmDelListId, setConfirmDelListId] = useState<string | null>(null);
  const [barExpanded, setBarExpanded] = useState(true);

  const visibleLists = useMemo(() => {
    const q = searchLists.trim().toLowerCase();
    return checklists
      .filter((cl) => {
        if (filterMode === 'archived' ? !cl.isArchived : cl.isArchived) return false;
        const done = cl.items.length > 0 && cl.items.every((i) => i.completed);
        if (filterMode === 'active' && done) return false;
        if (filterMode === 'completed' && !done) return false;
        if (filterMode === 'pinned' && !cl.isPinned) return false;
        if (!q) return true;
        return cl.title.toLowerCase().includes(q) || cl.items.some((i) => i.text.toLowerCase().includes(q));
      })
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        if (sortMode === 'alpha') return a.title.localeCompare(b.title);
        if (sortMode === 'completion') {
          const pa = a.items.length ? a.items.filter((i) => i.completed).length / a.items.length : 0;
          const pb = b.items.length ? b.items.filter((i) => i.completed).length / b.items.length : 0;
          return pb - pa;
        }
        return b.updatedAt - a.updatedAt;
      });
  }, [checklists, searchLists, filterMode, sortMode]);

  const activeList = visibleLists.find((l) => l.id === selectedId) ?? visibleLists[0] ?? null;
  const visibleItems = useMemo(() => {
    if (!activeList) return [];
    const q = inListSearch.trim().toLowerCase();
    return activeList.items
      .filter((it) => !q || it.text.toLowerCase().includes(q) || it.description.toLowerCase().includes(q))
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [activeList, inListSearch]);

  const doneCount = activeList ? activeList.items.filter((i) => i.completed).length : 0;
  const totalCount = activeList?.items.length ?? 0;
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  return (
    <div style={{ padding: 16, height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 18, marginRight: 8 }}>Checklists</strong>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, maxWidth: 280 }}>
          <Search size={14} color="var(--text-muted)" />
          <input className="input" placeholder="Search checklists & items..." value={searchLists} onChange={(e) => setSearchLists(e.target.value)} />
        </div>
        <select className="select" style={{ width: 'auto' }} value={filterMode} onChange={(e) => setFilterMode(e.target.value as any)}>
          <option value="all">Filter: All Active</option>
          <option value="active">Pending Only</option>
          <option value="completed">Completed Only</option>
          <option value="pinned">Pinned Only</option>
          <option value="archived">Archived</option>
        </select>
        <select className="select" style={{ width: 'auto' }} value={sortMode} onChange={(e) => setSortMode(e.target.value as any)}>
          <option value="updated">Sort: Recently Modified</option>
          <option value="alpha">Sort: Title A–Z</option>
          <option value="completion">Sort: Completion %</option>
        </select>
        <button className="btn soft" onClick={() => setBarExpanded((v) => !v)} title="Expand or collapse lists sidebar">
          <SlidersHorizontal size={13} /> {barExpanded ? 'Collapse Sidebar' : 'Expand Lists'}
        </button>
      </div>

      <div className="master-detail-grid" style={{ flex: 1, gridTemplateColumns: barExpanded ? undefined : 'minmax(0, 1fr)' }}>
        {barExpanded && (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0, overflow: 'hidden' }}>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="input"
                placeholder="New checklist..."
                value={newListTitle}
                onChange={(e) => setNewListTitle(e.target.value)}
                onKeyDown={async (e) => {
                  if (e.key === 'Enter' && newListTitle.trim()) {
                    const created: ChecklistList = {
                      id: newId('chk'),
                      title: newListTitle.trim(),
                      description: '',
                      categoryId: null,
                      tags: [],
                      dueDate: null,
                      colorHex: '#3E8473',
                      sortMode: 'manual',
                      isPinned: false,
                      isFavourite: false,
                      isArchived: false,
                      linkedNoteId: null,
                      isSample: false,
                      items: [],
                      createdAt: Date.now(),
                      updatedAt: Date.now(),
                    };
                    await saveDesktopChecklist(created);
                    setNewListTitle('');
                    setSelectedId(created.id);
                    await onReload();
                  }
                }}
              />
              <button
                className="btn primary"
                onClick={async () => {
                  if (!newListTitle.trim()) return;
                  const created: ChecklistList = {
                    id: newId('chk'),
                    title: newListTitle.trim(),
                    description: '',
                    categoryId: null,
                    tags: [],
                    dueDate: null,
                    colorHex: '#3E8473',
                    sortMode: 'manual',
                    isPinned: false,
                    isFavourite: false,
                    isArchived: false,
                    linkedNoteId: null,
                    isSample: false,
                    items: [],
                    createdAt: Date.now(),
                    updatedAt: Date.now(),
                  };
                  await saveDesktopChecklist(created);
                  setNewListTitle('');
                  setSelectedId(created.id);
                  await onReload();
                }}
              >
                <Plus size={14} />
              </button>
            </div>
            <div className="scroll-y" style={{ padding: 0 }}>
              {visibleLists.map((l) => {
                const lDone = l.items.filter((i) => i.completed).length;
                const lPct = l.items.length ? Math.round((lDone / l.items.length) * 100) : 0;
                return (
                  <div
                    key={l.id}
                    className={`note-item ${activeList?.id === l.id ? 'active' : ''}`}
                    onClick={() => setSelectedId(l.id)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: 13.5 }}>{l.title}</strong>
                      <span className="badge">{lPct}%</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                      {lDone}/{l.items.length} done {l.isPinned ? '· Pinned' : ''}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0, overflow: 'hidden' }}>
          {!activeList ? (
            <div style={{ fontSize: 13.5, color: 'var(--text-muted)' }}>Create or select a checklist to get started.</div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <strong style={{ fontSize: 17 }}>{activeList.title}</strong>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{doneCount} of {totalCount} completed · {pct}%</div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button className="btn" onClick={async () => { await saveDesktopChecklist({ ...activeList, isPinned: !activeList.isPinned }); await onReload(); }}>
                    <Pin size={13} color={activeList.isPinned ? 'var(--accent)' : undefined} />
                  </button>
                  <button className="btn" onClick={async () => { await saveDesktopChecklist({ ...activeList, isFavourite: !activeList.isFavourite }); await onReload(); }}>
                    <Heart size={13} color={activeList.isFavourite ? '#c94256' : undefined} />
                  </button>
                  <button className="btn" onClick={async () => { await saveDesktopChecklist({ ...activeList, isArchived: !activeList.isArchived }); await onReload(); }}>
                    <Archive size={13} />
                  </button>
                  {doneCount > 0 && (
                    <button
                      className="btn soft"
                      onClick={async () => {
                        await saveDesktopChecklist({ ...activeList, items: activeList.items.filter((i) => !i.completed) });
                        await onReload();
                      }}
                    >
                      Clear Done
                    </button>
                  )}
                  {confirmDelListId === activeList.id ? (
                    <button
                      className="btn danger-solid"
                      onClick={async () => {
                        await deleteDesktopChecklist(activeList.id);
                        setConfirmDelListId(null);
                        await onReload();
                      }}
                    >
                      Confirm Delete
                    </button>
                  ) : (
                    <button className="btn danger" onClick={() => setConfirmDelListId(activeList.id)}>
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>

              <div style={{ height: 6, borderRadius: 99, background: 'var(--surface-inset)', overflow: 'hidden' }}>
                <div style={{ height: '100%', width: `${pct}%`, background: activeList.colorHex || 'var(--accent)', transition: 'width 180ms ease' }} />
              </div>

              {/* Clean Add Item Bar with expandable secondary options */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="input"
                    placeholder={`Add item to ${activeList.title}...`}
                    value={newItemText}
                    onChange={(e) => setNewItemText(e.target.value)}
                    onKeyDown={async (e) => {
                      if (e.key === 'Enter' && newItemText.trim()) {
                        const updated: ChecklistList = {
                          ...activeList,
                          items: [
                            ...activeList.items,
                            {
                              id: newId('ci'),
                              listId: activeList.id,
                              section: 'General',
                              text: newItemText.trim(),
                              description: '',
                              completed: false,
                              priority: newItemPriority,
                              colorHex: null,
                              dueDate: newItemDue || null,
                              reminderAt: null,
                              sortOrder: activeList.items.length + 1,
                              createdAt: Date.now(),
                            },
                          ],
                          updatedAt: Date.now(),
                        };
                        await saveDesktopChecklist(updated);
                        setNewItemText('');
                        setNewItemDue('');
                        await onReload();
                      }
                    }}
                  />
                  <button className="btn" onClick={() => setShowItemOpts((v) => !v)} title="Priority & due date options">
                    {showItemOpts ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>
                  <button
                    className="btn primary"
                    onClick={async () => {
                      if (!newItemText.trim()) return;
                      await saveDesktopChecklist({
                        ...activeList,
                        items: [
                          ...activeList.items,
                          {
                            id: newId('ci'),
                            listId: activeList.id,
                            section: 'General',
                            text: newItemText.trim(),
                            description: '',
                            completed: false,
                            priority: newItemPriority,
                            colorHex: null,
                            dueDate: newItemDue || null,
                            reminderAt: null,
                            sortOrder: activeList.items.length + 1,
                            createdAt: Date.now(),
                          },
                        ],
                        updatedAt: Date.now(),
                      });
                      setNewItemText('');
                      setNewItemDue('');
                      await onReload();
                    }}
                  >
                    <Plus size={14} /> Add
                  </button>
                </div>
                {showItemOpts && (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <select className="select" style={{ width: 'auto' }} value={newItemPriority} onChange={(e) => setNewItemPriority(e.target.value as PriorityLevel)}>
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent</option>
                    </select>
                    <input className="input" style={{ width: 170 }} type="date" value={newItemDue} onChange={(e) => setNewItemDue(e.target.value)} />
                    <input className="input" style={{ flex: 1, minWidth: 160 }} placeholder="Search items inside this list..." value={inListSearch} onChange={(e) => setInListSearch(e.target.value)} />
                  </div>
                )}
              </div>

              <div className="scroll-y" style={{ padding: 0 }}>
                {visibleItems.map((it) => (
                  <div
                    key={it.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '8px 6px',
                      borderBottom: '1px solid var(--border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={async () => {
                        const updated = {
                          ...activeList,
                          items: activeList.items.map((x) => (x.id === it.id ? { ...x, completed: !x.completed } : x)),
                        };
                        await saveDesktopChecklist(updated);
                        await onReload();
                      }}
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: 6,
                        border: `1.5px solid ${it.completed ? activeList.colorHex : 'var(--border)'}`,
                        background: it.completed ? activeList.colorHex : 'transparent',
                        color: '#fff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                      }}
                    >
                      {it.completed && <Check size={12} />}
                    </button>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ textDecoration: it.completed ? 'line-through' : 'none', opacity: it.completed ? 0.55 : 1 }}>
                        {it.text}
                      </div>
                      {(it.dueDate || it.priority !== 'medium') && (
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {it.priority !== 'medium' ? `${it.priority.toUpperCase()} ` : ''}
                          {it.dueDate ? `Due ${it.dueDate}` : ''}
                        </div>
                      )}
                    </div>
                    <button
                      className="btn danger"
                      style={{ padding: '3px 7px' }}
                      title="Delete item"
                      onClick={async () => {
                        const updated = {
                          ...activeList,
                          items: activeList.items.filter((x) => x.id !== it.id),
                        };
                        await saveDesktopChecklist(updated);
                        await onReload();
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function StickiesWorkspace({
  stickies,
  onReload,
}: {
  stickies: StickyNote[];
  onReload: () => Promise<void> | void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null);

  return (
    <div className="scroll-y" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontSize: 18 }}>Sticky Notes Board</strong>
        <button
          className="btn primary"
          onClick={async () => {
            const st: StickyNote = {
              id: newId('stk'),
              title: 'Quick Sticky',
              content: 'Write a quick reminder...',
              colorHex: STICKY_COLORS[stickies.length % STICKY_COLORS.length],
              bgStyle: 'matte',
              size: 'medium',
              isPinned: false,
              isChecklist: false,
              checklistRows: [],
              isCollapsed: false,
              posX: 16,
              posY: 16,
              zIndex: 1,
              isSample: false,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            };
            await saveDesktopSticky(st);
            setEditingId(st.id);
            setDraftTitle(st.title);
            setDraftBody(st.content);
            await onReload();
          }}
        >
          <Plus size={14} /> New Sticky
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(245px, 1fr))', gap: 12 }}>
        {stickies.map((st) => {
          const isEd = editingId === st.id;
          return (
            <div key={st.id} className="card" style={{ background: st.colorHex, color: '#221d15', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                {isEd ? (
                  <input className="input" value={draftTitle} onChange={(e) => setDraftTitle(e.target.value)} style={{ background: 'rgba(255,255,255,0.65)', color: '#221d15' }} />
                ) : (
                  <strong>{st.title || 'Sticky Note'}</strong>
                )}
                <button
                  className="btn"
                  style={{ padding: '3px 6px', background: 'rgba(255,255,255,0.45)', color: '#221d15' }}
                  onClick={async () => {
                    await saveDesktopSticky({ ...st, isPinned: !st.isPinned });
                    await onReload();
                  }}
                >
                  <Pin size={12} />
                </button>
              </div>
              {isEd ? (
                <textarea className="textarea" rows={4} value={draftBody} onChange={(e) => setDraftBody(e.target.value)} style={{ background: 'rgba(255,255,255,0.65)', color: '#221d15' }} />
              ) : (
                <p style={{ fontSize: 13.5, margin: 0, whiteSpace: 'pre-wrap' }}>{st.content}</p>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', paddingTop: 4 }}>
                <div style={{ display: 'flex', gap: 4 }}>
                  {STICKY_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={async () => {
                        await saveDesktopSticky({ ...st, colorHex: c });
                        await onReload();
                      }}
                      style={{
                        width: 14,
                        height: 14,
                        borderRadius: 99,
                        background: c,
                        border: st.colorHex === c ? '1.5px solid #221d15' : '1px solid rgba(0,0,0,0.2)',
                        cursor: 'pointer',
                      }}
                    />
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  {isEd ? (
                    <button
                      className="btn primary"
                      style={{ padding: '4px 8px', fontSize: 11.5 }}
                      onClick={async () => {
                        await saveDesktopSticky({ ...st, title: draftTitle, content: draftBody });
                        setEditingId(null);
                        await onReload();
                      }}
                    >
                      Done
                    </button>
                  ) : (
                    <button
                      className="btn"
                      style={{ padding: '4px 8px', fontSize: 11.5, background: 'rgba(255,255,255,0.5)', color: '#221d15' }}
                      onClick={() => {
                        setEditingId(st.id);
                        setDraftTitle(st.title);
                        setDraftBody(st.content);
                      }}
                    >
                      Edit
                    </button>
                  )}
                  {confirmDelId === st.id ? (
                    <button
                      className="btn danger-solid"
                      style={{ padding: '4px 8px', fontSize: 11.5 }}
                      onClick={async () => {
                        await deleteDesktopSticky(st.id);
                        setConfirmDelId(null);
                        await onReload();
                      }}
                    >
                      Confirm
                    </button>
                  ) : (
                    <button
                      className="btn danger"
                      style={{ padding: '4px 8px', fontSize: 11.5 }}
                      onClick={() => setConfirmDelId(st.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
