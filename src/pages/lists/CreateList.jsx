import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams, useParams, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
    DndContext, DragOverlay, pointerWithin,
    PointerSensor, useSensor, useSensors, useDroppable, useDraggable
} from '@dnd-kit/core';
import {
    SortableContext, useSortable, rectSortingStrategy, arrayMove
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { IoSettingsSharp } from 'react-icons/io5';
import { getTemplateById, createList, updateList, getListById, incrementTemplateUses, DEFAULT_TIER_CONFIG, TIER_COLORS_PALETTE } from '../../lib/listService';
import { searchWorks } from '../../lib/workAdapters';
import { workType } from '../../lib/workTypes';
import { getDiscoverWorks } from '../../lib/discoverWorksService';
import { getPopularCharacters, searchCharacters } from '../../lib/characterService';
import { getTierLabelFontSize } from '../../lib/tierLabel';
import { navigateBackOrHome } from '../../lib/navigation';
import { navigatePwaRoute } from '../../lib/pwaRouteTransition';
import CustomItemGroupsPicker from '../../components/CustomItemGroupsPicker';
import { ListPostPreview, generateListImage } from './ViewList';
import { requestGuestListRegistration, saveGuestListDraft } from '../../lib/guestListDraft';
import GuestListShareDialog from '../../components/GuestListShareDialog';
import TierLabelEditor from './TierLabelEditor';
import AlignmentBoard from '../../components/AlignmentBoard';
import AlignmentEditCell from '../../components/AlignmentEditCell';
import AlignmentConfigEditor from '../../components/AlignmentConfigEditor';
import { alignmentCells, alignmentItem, alignmentToEditor, alignmentToStored, moveAlignmentItem, validateAlignmentConfig, createAlignmentConfig, reconcileAlignmentContent } from '../../lib/alignment';
import '../ReviewDetail.css';
import './CreateList.css';

// ─── Icons ────────────────────────────────────────────────────────────────────
const IconSearch = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
    </svg>
);
const IconPlus = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
    </svg>
);
const IconCheck = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="20 6 9 17 4 12" />
    </svg>
);
const IconGlobe = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <line x1="2" y1="12" x2="22" y2="12" />
        <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </svg>
);
const IconLock = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
);
const IconSave = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
        <polyline points="17 21 17 13 7 13 7 21" />
        <polyline points="7 3 7 8 15 8" />
    </svg>
);
const IconEdit = () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
    </svg>
);
const IconTemplate = () => (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <line x1="3" y1="10" x2="21" y2="10" />
        <line x1="9" y1="10" x2="9" y2="22" />
    </svg>
);
const IconX = () => (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
    </svg>
);
const IconSettings = () => <IoSettingsSharp aria-hidden="true" />;
const IconChevronUp = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m6 14 6-6 6 6" /></svg>;
const IconChevronDown = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m6 10 6 6 6-6" /></svg>;
const IconChevronRight = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="9 18 15 12 9 6" />
    </svg>
);
const IconChevronLeft = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="15 18 9 12 15 6" />
    </svg>
);

// ─── Main Component ────────────────────────────────────────────────────────────
const SEARCH_SECTIONS = [
    { id: 'anime', label: 'Anime', hint: 'Series y películas', color: '#f472b6', icon: 'M4 7h16v11H4zM8 3l4 4 4-4' },
    { id: 'manga', label: 'Manga', hint: 'Tomos y capítulos', color: '#fb923c', icon: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5zM4 5.5v16' },
    { id: 'character', label: 'Personajes', hint: 'Anime, manga y videojuegos', color: '#a78bfa', icon: 'M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM4 21a8 8 0 0 1 16 0' },
    { id: 'game', label: 'Juegos', hint: 'Todas las plataformas', color: '#60a5fa', icon: 'M6 11h4M8 9v4M15 12h.01M18 10h.01M17.3 5H6.7a4 4 0 0 0-3.95 3.4L2 14a3 3 0 0 0 5.4 2.2L9 14h6l1.6 2.2A3 3 0 0 0 22 14l-.75-5.6A4 4 0 0 0 17.3 5z' },
];

/** Secciones del buscador en listas libres: primero eliges qué buscar. */
function SearchSections({ onPick }) {
    return <div className="cl-sections">
        <div className="cl-results-heading">¿Qué quieres añadir?</div>
        <div className="cl-sections-grid">{SEARCH_SECTIONS.map(section => <button key={section.id} type="button" className="cl-section" onClick={() => onPick(section.id)} style={{ '--section-color': section.color }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={section.icon} /></svg>
            <span>{section.label}</span>
        </button>)}</div>
    </div>;
}

function SectionBack({ section, onBack }) {
    return <button type="button" className="cl-section-back" onClick={onBack} aria-label="Volver a las secciones">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
        {SEARCH_SECTIONS.find(item => item.id === section)?.label}
    </button>;
}

// Personajes: en los grids llenan la casilla (las portadas se ven enteras).
const isCharacterItem = item => item?.media_type === 'character' || item?.type === 'character' || String(item?.id || '').startsWith('catalog:character:');

/** Resultado del buscador: se pulsa para mandarlo a la biblioteca o se arrastra directo a la lista. */
function DraggableResult({ dragId, searchItem, disabled, children, ...props }) {
    const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id: dragId, data: { searchItem }, disabled });
    return <button ref={setNodeRef} type="button" {...props} {...attributes} {...listeners} disabled={disabled}
        style={{ opacity: isDragging ? 0.4 : undefined, touchAction: 'manipulation' }}>{children}</button>;
}

const CHARACTER_KINDS = [['all', 'Todos'], ['anime', 'Anime y manga'], ['game', 'Videojuegos']];
function CharacterKindControl({ value, onChange }) {
    return <div className="cl-ranking-media-control in-search" role="group" aria-label="Filtrar personajes por origen">
        {CHARACTER_KINDS.map(([id, label]) => <button key={id} type="button" className={value === id ? 'active' : ''} aria-pressed={value === id} onClick={() => onChange(id)}>{label}</button>)}
    </div>;
}

export default function CreateList() {
    const { id } = useParams();
    const [searchParams] = useSearchParams();
    const templateId = searchParams.get('template');
    const fromListId = searchParams.get('fromList');
    const publishDraftKey = searchParams.get('publishDraft');
    const standaloneType = searchParams.get('type');
    const navigate = useNavigate();
    const { user, profile } = useAuth();

    const [template, setTemplate] = useState(null);
    const [linkedTemplateId, setLinkedTemplateId] = useState(templateId);
    const [listType, setListType] = useState('tierlist');
    const [mediaType, setMediaType] = useState('game');
    const [title, setTitle] = useState('');
    const [typeConfig, setTypeConfig] = useState({});
    const [pool, setPool] = useState([]);
    const [content, setContent] = useState(null);

    const [searchQuery, setSearchQuery] = useState('');
    // Listas libres (sin plantilla): antes de buscar se elige sección (anime, manga, personajes, juegos).
    const [searchSection, setSearchSection] = useState(null);
    // Dentro de «Personajes»: todos, anime y manga (AniList) o videojuegos (IGDB).
    const [characterKind, setCharacterKind] = useState('all');
    const sectionMode = !template && listType !== 'ranking';
    const searchLabel = (searchSection || mediaType) === 'character' ? 'personajes' : workType(searchSection || mediaType).plural.toLowerCase();
    const [searchResults, setSearchResults] = useState([]);
    const [isSearching, setIsSearching] = useState(false);
    const defaultResultsCache = useRef({});

    const [customName, setCustomName] = useState('');
    const [customImageUrl, setCustomImageUrl] = useState('');
    const [customEntryOpen, setCustomEntryOpen] = useState(false);

    const [activeItem, setActiveItem] = useState(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState(null);
    const [visibility, setVisibility] = useState('public');
    const [activeTab, setActiveTab] = useState('search');
    const [modalTarget, setModalTarget] = useState(null);
    const [rankingSlotTarget, setRankingSlotTarget] = useState(null);
    const [defaultTitleSet, setDefaultTitleSet] = useState(false);

    // Sidebar colapsable y edición de título inline
    const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    
    // UI states
    const [editingTitle, setEditingTitle] = useState(false);
    const [guestFinishOpen, setGuestFinishOpen] = useState(false);
    const [guestDraftKey, setGuestDraftKey] = useState(null);
    const [guestImageUrl, setGuestImageUrl] = useState('');
    const [guestImageLoading, setGuestImageLoading] = useState(false);
    const [guestImageError, setGuestImageError] = useState('');
    const guestPreviewRef = useRef(null);
    const guestPreviewContent = listType === 'ranking'
        ? Array.from({ length: typeConfig.max_items || 3 }, (_, index) => content?.[`r${index}`]?.[0] || null)
        : listType === 'alignment' ? Object.fromEntries(Object.entries(content || {}).map(([key, value]) => [key, alignmentItem(value)]))
        : listType === 'grid'
            ? Object.fromEntries((typeConfig.cells || []).map((_, index) => [`c${index}`, content?.[`c${index}`]?.[0] || null]))
            : content || {};
    const guestPreviewItems = Array.isArray(guestPreviewContent)
        ? guestPreviewContent.filter(Boolean)
        : Object.values(guestPreviewContent).flatMap(value => Array.isArray(value) ? value.filter(Boolean) : value ? [value] : []);
    const guestPreviewCover = guestPreviewItems.find(item => item.image_url || item.cover_url || item.cover?.url);
    const guestPreviewList = { title, list_type: listType, type_config: typeConfig, content: guestPreviewContent };

    useEffect(() => {
        if (isMobileSearchOpen) {
            document.body.style.overflow = 'hidden';
        } else {
            document.body.style.overflow = '';
        }
        return () => {
            document.body.style.overflow = '';
        };
    }, [isMobileSearchOpen]);

    useEffect(() => {
        if (id) return;
        if (templateId) {
            if (template && !defaultTitleSet) {
                setTitle(profile
                    ? `${template.title} (${profile.display_name || profile.username || 'Usuario'})`
                    : template.title);
                setDefaultTitleSet(true);
            }
        } else if (fromListId) {
            // Handled when list loads
        } else if (standaloneType === 'ranking') {
            if (!defaultTitleSet) {
                setTitle(profile ? `Nuevo ranking (${profile.display_name || profile.username || 'Usuario'})` : 'Nuevo ranking');
                setDefaultTitleSet(true);
            }
        } else if (standaloneType === 'alignment') {
            if (!defaultTitleSet) {
                setTitle(profile ? `Nuevo alineamiento (${profile.display_name || profile.username || 'Usuario'})` : 'Nuevo alineamiento');
                setDefaultTitleSet(true);
            }
        } else if (standaloneType) {
            if (!defaultTitleSet) {
                const label = standaloneType === 'grid' ? 'cuadrícula' : 'tierlist';
                setTitle(profile ? `Nueva ${label} (${profile.display_name || profile.username || 'Usuario'})` : `Nueva ${label}`);
                setDefaultTitleSet(true);
            }
        } else {
            if (!defaultTitleSet) {
                setTitle(profile ? `Nueva tierlist (${profile.display_name || profile.username || 'Usuario'})` : 'Nueva tierlist');
                setDefaultTitleSet(true);
            }
        }
    }, [id, templateId, fromListId, standaloneType, template, profile, defaultTitleSet, navigate]);

    // Cada pantalla del editor se inicializa UNA vez. Antes, al volver a la pestaña Supabase refrescaba la
    // sesión, cambiaba `profile` y este efecto se volvía a ejecutar, reiniciando la lista a medio hacer.
    const editorKey = [id || '', templateId || '', fromListId || '', standaloneType || '', publishDraftKey || ''].join('|');
    const autosaveKey = `list-editor-autosave:${editorKey}`;
    const loadedEditorKey = useRef(null);
    const restoredFromAutosave = useRef(false);

    // ── Load template or existing list ──
    useEffect(() => {
        if (loadedEditorKey.current === editorKey) return;
        loadedEditorKey.current = editorKey;
        restoredFromAutosave.current = false;
        // Si la pestaña se recargó o el navegador la descartó, se recupera lo que llevabas.
        if (!id) {
            try {
                const saved = JSON.parse(sessionStorage.getItem(autosaveKey) || 'null');
                const editor = saved?.editor;
                if (editor?.content && editor?.typeConfig) {
                    setTitle(editor.title || '');
                    setListType(editor.listType || 'tierlist');
                    setMediaType(editor.mediaType || 'game');
                    setTypeConfig(editor.typeConfig);
                    setLinkedTemplateId(editor.templateId || null);
                    setContent(editor.content);
                    setPool(editor.pool || []);
                    setVisibility(editor.visibility || 'public');
                    setDefaultTitleSet(true);
                    restoredFromAutosave.current = true;
                    if (editor.templateId) getTemplateById(editor.templateId).then(setTemplate).catch(err => console.error('No se pudo volver a cargar la plantilla:', err));
                    return;
                }
            } catch { /* autoguardado corrupto: se empieza de cero */ }
        }
        if (publishDraftKey) {
            try {
                const stored = sessionStorage.getItem(`share-list-draft:${publishDraftKey}`);
                if (!stored) throw new Error('No se encontró el borrador de la lista.');
                const draft = JSON.parse(stored);
                const editor = draft.editor;
                if (!editor?.content || !editor?.typeConfig) throw new Error('El borrador de la lista está incompleto.');
                if (editor.listType === 'alignment') alignmentToStored(editor.typeConfig, editor.content);
                setTitle(editor.title || '');
                setListType(editor.listType || 'tierlist');
                setMediaType(editor.mediaType || 'game');
                setTypeConfig(editor.typeConfig);
                setLinkedTemplateId(editor.templateId || null);
                setContent(editor.content);
                setPool(editor.pool || []);
                setVisibility(editor.visibility || 'public');
                setDefaultTitleSet(true);
                if (editor.templateId) getTemplateById(editor.templateId).then(setTemplate).catch(err => console.error('No se pudo volver a cargar la plantilla:', err));
            } catch (err) {
                setError(err.message || 'No se pudo recuperar el borrador de la lista.');
            }
        } else if (standaloneType === 'ranking' && !templateId) {
            const config = { ...DEFAULT_TIER_CONFIG.ranking, max_items: 3 };
            setTemplate(null);
            setLinkedTemplateId(null);
            setListType('ranking');
            setMediaType('game');
            setTypeConfig(config);
            setContent(Object.fromEntries(Array.from({ length: config.max_items }, (_, index) => [`r${index}`, []])));
            setPool([]);
            setDefaultTitleSet(false);
        } else if (standaloneType && standaloneType !== 'ranking' && !templateId && !fromListId && !id) {
            const config = standaloneType === 'alignment' ? createAlignmentConfig() : JSON.parse(JSON.stringify(DEFAULT_TIER_CONFIG[standaloneType] || DEFAULT_TIER_CONFIG.tierlist));
            setTemplate(null);
            setLinkedTemplateId(null);
            setListType(standaloneType);
            setMediaType('game');
            setTypeConfig(config);
            if (standaloneType === 'alignment') setContent(alignmentToEditor(config));
            else if (standaloneType === 'grid') setContent(Object.fromEntries(config.cells.map((_, index) => [`c${index}`, []])));
            else setContent(Object.fromEntries(config.tiers.map(tier => [tier.id, []])));
            setPool([]);
            setDefaultTitleSet(false);
        } else if (!templateId && !fromListId && !id) {
            const config = JSON.parse(JSON.stringify(DEFAULT_TIER_CONFIG.tierlist));
            setTemplate(null);
            setLinkedTemplateId(null);
            setListType('tierlist');
            setMediaType('game');
            setTypeConfig(config);
            setContent(Object.fromEntries(config.tiers.map(tier => [tier.id, []])));
            setPool([]);
            setDefaultTitleSet(false);
        } else if (templateId) {
            getTemplateById(templateId).then(data => {
                setTemplate(data);
                setLinkedTemplateId(data.id);
                setListType(data.list_type);
                setMediaType(data.media_type);
                setTypeConfig(data.type_config);
                let initialContent = {};
                if (data.list_type === 'tierlist') {
                    data.type_config.tiers.forEach(t => (initialContent[t.id] = []));
                } else if (data.list_type === 'ranking') {
                    for (let i = 0; i < data.type_config.max_items; i++) initialContent[`r${i}`] = [];
                } else if (data.list_type === 'grid') {
                    data.type_config.cells.forEach((_, i) => (initialContent[`c${i}`] = []));
                } else if (data.list_type === 'alignment') {
                    initialContent = alignmentToEditor(data.type_config);
                }
                setContent(initialContent);
                setPool(data.default_items || []);
            }).catch(err => setError(err.message));
        } else if (fromListId) {
            getListById(fromListId).then(data => {
                setLinkedTemplateId(data.template_id || null);
                if (data.template_id) {
                    getTemplateById(data.template_id).then(t => setTemplate(t)).catch(() => {});
                }
                setListType(data.list_type);
                setMediaType(data.media_type);
                setTypeConfig(data.type_config);
                let initialContent = {};
                if (data.list_type === 'tierlist') {
                    (data.type_config?.tiers || []).forEach(t => (initialContent[t.id] = []));
                } else if (data.list_type === 'ranking') {
                    const max = data.type_config?.max_items || 10;
                    for (let i = 0; i < max; i++) initialContent[`r${i}`] = [];
                } else if (data.list_type === 'grid') {
                    (data.type_config?.cells || []).forEach((_, i) => (initialContent[`c${i}`] = []));
                } else if (data.list_type === 'alignment') {
                    initialContent = alignmentToEditor(data.type_config);
                }
                setContent(initialContent);

                // Recopilamos todos los ítems de la lista para ponerlos en el pool de la nueva lista
                const allItems = [];
                if (data.content) {
                    if (Array.isArray(data.content)) {
                        allItems.push(...data.content.filter(Boolean));
                    } else if (typeof data.content === 'object') {
                        Object.values(data.content).forEach(val => {
                            if (Array.isArray(val)) allItems.push(...val.filter(Boolean));
                            else if (val) allItems.push(val);
                        });
                    }
                }
                if (Array.isArray(data.pool)) {
                    allItems.push(...data.pool.filter(Boolean));
                }
                const seen = new Set();
                const uniquePool = allItems.filter(item => {
                    const k = item.id || item.name;
                    if (!k || seen.has(k)) return false;
                    seen.add(k);
                    return true;
                });
                setPool(uniquePool);
                setTitle(profile ? `${data.title} (${profile.display_name || profile.username || 'Usuario'})` : data.title);
                setDefaultTitleSet(true);
            }).catch(err => setError(err.message));
        } else if (id) {
            getListById(id).then(data => {
                setLinkedTemplateId(data.template_id || null);
                setTitle(data.title);
                setListType(data.list_type);
                setMediaType(data.media_type);
                setTypeConfig(data.type_config);
                let loadedContent = data.content;
                if (data.list_type === 'ranking') {
                    loadedContent = {};
                    data.content.forEach((item, i) => { loadedContent[`r${i}`] = item ? [item] : []; });
                } else if (data.list_type === 'grid') {
                    loadedContent = {};
                    data.type_config.cells.forEach((_, i) => {
                        loadedContent[`c${i}`] = data.content[`c${i}`] ? [data.content[`c${i}`]] : [];
                    });
                } else if (data.list_type === 'alignment') {
                    loadedContent = alignmentToEditor(data.type_config, data.content);
                }
                setContent(loadedContent);
                setVisibility(data.visibility || 'public');
                setPool(data.pool || []);
                if (data.template_id) {
                    getTemplateById(data.template_id).then(t => setTemplate(t)).catch(() => {});
                }
            }).catch(err => setError(err.message));
        }
    }, [editorKey, autosaveKey, templateId, fromListId, id, profile, standaloneType, publishDraftKey, navigate]);

    // Autoguardado del progreso (solo listas nuevas) mientras editas.
    useEffect(() => {
        if (id || !content || !typeConfig || loadedEditorKey.current !== editorKey) return undefined;
        const timer = setTimeout(() => {
            try {
                sessionStorage.setItem(autosaveKey, JSON.stringify({ editor: {
                    title, listType, mediaType, typeConfig, content, pool, visibility,
                    templateId: template?.id || linkedTemplateId || null,
                } }));
            } catch { /* sin espacio: no pasa nada */ }
        }, 300);
        return () => clearTimeout(timer);
    }, [id, editorKey, autosaveKey, title, listType, mediaType, typeConfig, content, pool, visibility, template, linkedTemplateId]);

    useEffect(() => {
        if (!guestFinishOpen) return undefined;
        let active = true;
        let objectUrl = null;
        setGuestImageLoading(true);
        setGuestImageError('');
        setGuestImageUrl('');
        const preview = guestPreviewRef.current?.querySelector('.vl-post-visual-wrapper');
        const coverUrl = guestPreviewCover?.image_url || guestPreviewCover?.cover_url || guestPreviewCover?.cover?.url || '';
        generateListImage(preview, title, 'Invitado', null, '#14b8a6', 'invitado', coverUrl, listType, false)
            .then(blob => {
                if (!active) return;
                objectUrl = URL.createObjectURL(blob);
                setGuestImageUrl(objectUrl);
            })
            .catch(error => {
                console.error('No se pudo preparar la imagen de la lista invitada:', error);
                if (active) setGuestImageError('No se pudo generar la vista previa. Inténtalo de nuevo.');
            })
            .finally(() => { if (active) setGuestImageLoading(false); });
        return () => {
            active = false;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [guestFinishOpen]);

    // ── Search ──
    useEffect(() => {
        const query = searchQuery.trim();
        const controller = new AbortController();
        if (sectionMode && !searchSection) { setSearchResults([]); setIsSearching(false); return () => controller.abort(); }
        const searchTypes = sectionMode ? [searchSection] : !template ? ['game', 'anime', 'manga'] : [mediaType];
        if (!query) {
            const cachedResults = defaultResultsCache.current[mediaType];
            if (template && cachedResults) {
                setSearchResults(cachedResults);
                setIsSearching(false);
                return () => controller.abort();
            }
            setIsSearching(true);
            Promise.allSettled(searchTypes.map(async type => {
                // Personajes: otra fuente (AniList), ya con la forma de un elemento.
                if (type === 'character') return getPopularCharacters(24, { signal: controller.signal, kind: characterKind });
                const works = await getDiscoverWorks(type);
                return [...works]
                    .sort((a, b) => b.registrations - a.registrations || b.databasePopularity - a.databasePopularity || (b.externalScore || 0) - (a.externalScore || 0) || a.title.localeCompare(b.title, 'es'))
                    .slice(0, 24)
                    .map(work => ({ ...work, media_type: type, name: work.title, image_url: work.image, release_date: work.release_date || work.first_release_date || work.start_date }));
            })).then(results => {
                const byType = Object.fromEntries(searchTypes.map((type, index) => [
                    type,
                    results[index]?.status === 'fulfilled' ? results[index].value : [],
                ]));
                const popular = [];
                for (let offset = 0; searchTypes.some(type => offset < byType[type].length); offset += 3) {
                    searchTypes.forEach(type => popular.push(...byType[type].slice(offset, offset + 3)));
                }
                if (template) defaultResultsCache.current[mediaType] = popular;
                if (!controller.signal.aborted) setSearchResults(popular);
            }).catch(error => {
                if (!controller.signal.aborted) {
                    console.error('No se pudieron cargar las obras populares:', error);
                    setSearchResults([]);
                }
            }).finally(() => {
                if (!controller.signal.aborted) setIsSearching(false);
            });
            return () => controller.abort();
        }
        if (query.length < 2) return () => controller.abort();
        const timer = setTimeout(async () => {
            setIsSearching(true);
            try {
                const results = await Promise.allSettled(searchTypes.map(type => type === 'character' ? searchCharacters(query, 24, { signal: controller.signal, kind: characterKind }) : searchWorks(type, query, 24, { signal: controller.signal })));
                const byType = Object.fromEntries(searchTypes.map((type, index) => [
                    type,
                    results[index]?.status === 'fulfilled'
                        ? results[index].value.map(work => ({ ...work, media_type: type }))
                        : [],
                ]));
                const allResults = [];
                for (let offset = 0; searchTypes.some(type => offset < byType[type].length); offset += 3) {
                    searchTypes.forEach(type => allResults.push(...byType[type].slice(offset, offset + 3)));
                }
                if (!controller.signal.aborted) setSearchResults(allResults);
            } catch (err) {
                if (!controller.signal.aborted) console.error(err);
            } finally {
                if (!controller.signal.aborted) setIsSearching(false);
            }
        }, 350);
        return () => { clearTimeout(timer); controller.abort(); };
    }, [searchQuery, mediaType, template, searchSection, sectionMode, characterKind]);

    // Resultado de búsqueda → elemento de la lista.
    const toListItem = useCallback((item) => {
        const itemType = item.media_type || mediaType;
        const itemId = !template && !String(item.id).startsWith('catalog:') ? `catalog:${itemType}:${item.id}` : String(item.id);
        return {
            ...item,
            id: itemId,
            name: item.name || item.title,
            catalog_id: item.catalog_id || String(item.id),
            image_url: item.image_url || item.cover_url || item.cover?.url,
            ...(!template ? { media_type: itemType } : {}),
        };
    }, [mediaType, template]);

    const handleAddToPool = useCallback((item) => {
        const newItem = toListItem(item);
        const itemId = newItem.id;
        if (listType === 'ranking' && !template) {
            const alreadySelected = Object.values(content || {}).flat().some(existing => String(existing?.id) === itemId)
                || pool.some(existing => String(existing?.id) === itemId);
            if (alreadySelected) return;
            const positions = Array.from({ length: Number(typeConfig.max_items) || 3 }, (_, index) => `r${index}`);
            const openPosition = rankingSlotTarget && !(content?.[rankingSlotTarget] || []).length
                ? rankingSlotTarget
                : positions.find(position => !(content?.[position] || []).length);
            if (openPosition) {
                setContent(previous => ({ ...previous, [openPosition]: [newItem] }));
                setRankingSlotTarget(null);
                return;
            }
        }
        setPool(prev => {
            if (prev.find(i => i.id === itemId)) return prev;
            return [...prev, newItem];
        });
    }, [listType, template, content, pool, typeConfig.max_items, rankingSlotTarget, toListItem]);

    const handleAddGroup = group => {
        const items = (group.items || []).map((item, index) => ({
            ...item,
            id: `group-${group.id}-${item.id || index}`,
            name: item.name || item.title || `Elemento ${index + 1}`,
            image_url: item.image_url || item.cover_url || item.cover_image || '',
            source_group_id: group.id,
        }));
        if (listType === 'ranking' && !template) {
            setContent(previous => {
                const next = { ...previous };
                const openPositions = Array.from({ length: Number(typeConfig.max_items) || 3 }, (_, index) => `r${index}`).filter(position => !(next[position] || []).length);
                items.slice(0, openPositions.length).forEach((item, index) => { next[openPositions[index]] = [item]; });
                return next;
            });
            return;
        }
        setPool(previous => {
            const existing = new Set([
                ...previous.map(item => String(item.id)),
                ...Object.values(content || {}).flatMap(value => (Array.isArray(value) ? value : [value]).filter(Boolean).map(item => String(item.id))),
            ]);
            return [...previous, ...items.filter(item => !existing.has(String(item.id)))];
        });
    };

    const replaceAlignmentItem = (cellId, item) => {
        const displaced = alignmentItem(content[cellId]);
        setContent(previous => ({ ...previous, [cellId]: item ? [item] : [] }));
        setPool(previous => {
            const next = [...previous];
            for (const value of [displaced, item].filter(Boolean)) {
                if (!next.some(existing => String(existing.id) === String(value.id))) next.push(value);
            }
            return next;
        });
    };

    const handleModalItemSelect = (item) => {
        const itemType = item.media_type || mediaType;
        const itemId = !template && !String(item.id).startsWith('catalog:') ? `catalog:${itemType}:${item.id}` : String(item.id);
        const newItem = { id: itemId, catalog_id: item.catalog_id || String(item.id), media_type: itemType, name: item.name || item.title, image_url: item.image_url || item.cover_url || item.cover?.url };
        if (listType === 'alignment' && modalTarget?.startsWith('a:')) {
            replaceAlignmentItem(modalTarget, newItem);
        } else if (modalTarget === 'pool') {
            setPool(prev => {
                if (prev.find(i => i.id === itemId)) return prev;
                return [...prev, newItem];
            });
        } else if (modalTarget && modalTarget.startsWith('c')) {
            setContent(prev => ({ ...prev, [modalTarget]: [newItem] }));
            setPool(prev => {
                if (prev.find(i => i.id === itemId)) return prev;
                return [...prev, newItem];
            });
        } else if (modalTarget && modalTarget.startsWith('r')) {
            setContent(prev => ({ ...prev, [modalTarget]: [newItem] }));
            setPool(prev => prev.filter(existing => String(existing.id) !== itemId));
        }
        setModalTarget(null);
    };

    const handleAddCustom = () => {
        if (!customName || !customImageUrl) return;
        const newItem = { id: `custom_${Date.now()}`, name: customName, image_url: customImageUrl, ...(listType === 'ranking' && !template ? { media_type: mediaType } : {}) };
        if (listType === 'alignment' && modalTarget?.startsWith('a:')) {
            replaceAlignmentItem(modalTarget, newItem);
        } else if (modalTarget === 'pool') {
            setPool(prev => [...prev, newItem]);
        } else if (modalTarget && modalTarget.startsWith('c')) {
            setContent(prev => ({ ...prev, [modalTarget]: [newItem] }));
            setPool(prev => [...prev, newItem]);
        } else if (modalTarget && modalTarget.startsWith('r')) {
            setContent(prev => ({ ...prev, [modalTarget]: [newItem] }));
        }
        setCustomName('');
        setCustomImageUrl('');
        setModalTarget(null);
    };

    // ─── DnD ──────────────────────────────────────────────────────────────────
    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

    const [dragFromSearch, setDragFromSearch] = useState(false);
    const handleDragStart = useCallback((event) => {
        const { active } = event;
        // Desde el buscador no hay «vuelta» animada al soltar (se queda en el sitio donde lo dejas).
        setDragFromSearch(Boolean(active.data.current?.searchItem));
        if (active.data.current?.searchItem) { setActiveItem(toListItem(active.data.current.searchItem)); return; }
        const item = active.data.current?.item || pool.find(i => i.id === active.id)
            || Object.values(content).flat().find(i => i?.id === active.id);
        setActiveItem(item || { id: active.id });
    }, [pool, content, toListItem]);

    const handleDragEnd = useCallback((event) => {
        setActiveItem(null);
        const { active, over } = event;
        if (!over) return;
        // Arrastrado directamente desde el buscador (sin pasar por la biblioteca).
        if (active.data.current?.searchItem) {
            const item = toListItem(active.data.current.searchItem);
            const target = over.data.current?.sortable?.containerId || over.id;
            const exists = pool.some(value => String(value.id) === String(item.id))
                || Object.values(content || {}).flat().some(value => String(value?.id) === String(item.id));
            if (exists) return;
            const toPool = value => value && setPool(previous => previous.some(entry => String(entry.id) === String(value.id)) ? previous : [...previous, value]);
            if (target === 'pool') return toPool(item);
            if (!Object.hasOwn(content || {}, target)) return;
            if (listType === 'tierlist') {
                setContent(previous => ({ ...previous, [target]: [...(previous[target] || []), item] }));
            } else {
                // Grid, ranking y alineamiento: una casilla = un elemento; el que hubiera vuelve a la biblioteca.
                const displaced = listType === 'alignment' ? alignmentItem(content[target]) : content[target]?.[0];
                setContent(previous => ({ ...previous, [target]: [item] }));
                toPool(displaced);
            }
            return;
        }
        if (listType === 'alignment') {
            const source = active.data.current?.alignmentCell;
            const target = over.data.current?.sortable?.containerId || over.id;
            const item = source ? alignmentItem(content[source]) : pool.find(value => value.id === active.id);
            if (!item || source === target) return;
            if (target === 'pool') {
                if (source) setContent(previous => ({ ...previous, [source]: [] }));
                setPool(previous => previous.some(value => String(value.id) === String(item.id)) ? previous : [...previous, item]);
            } else if (Object.hasOwn(content, target)) {
                if (source) setContent(previous => moveAlignmentItem(typeConfig, previous, source, target));
                else {
                    const displaced = alignmentItem(content[target]);
                    setContent(previous => ({ ...previous, [target]: [item] }));
                    if (displaced) setPool(previous => previous.some(value => String(value.id) === String(displaced.id)) ? previous : [...previous, displaced]);
                }
            }
            return;
        }
        const sourceContainer = active.data.current?.sortable?.containerId || 'pool';
        const targetContainer = over.data.current?.sortable?.containerId || over.id;
        if (sourceContainer === targetContainer) return;

        if (listType !== 'tierlist' && targetContainer !== 'pool' && content[targetContainer]?.length >= 1) {
            const existingItem = content[targetContainer][0];
            const draggedItem = sourceContainer === 'pool'
                ? pool.find(i => i.id === active.id)
                : content[sourceContainer]?.find(i => i.id === active.id);
            if (!draggedItem) return;
            setPool(prev => {
                let newPool = prev;
                if (sourceContainer === 'pool') newPool = newPool.filter(i => i.id !== active.id);
                return [...newPool, existingItem];
            });
            setContent(prev => ({
                ...prev,
                ...(sourceContainer !== 'pool' && { [sourceContainer]: prev[sourceContainer].filter(i => i.id !== active.id) }),
                [targetContainer]: [draggedItem]
            }));
            return;
        }

        if (sourceContainer === 'pool') {
            const item = pool.find(i => i.id === active.id);
            if (!item) return;
            setPool(prev => prev.filter(i => i.id !== active.id));
            setContent(prev => ({ ...prev, [targetContainer]: [...(prev[targetContainer] || []), item] }));
        } else if (targetContainer === 'pool') {
            const item = content[sourceContainer]?.find(i => i.id === active.id);
            if (!item) return;
            setContent(prev => ({ ...prev, [sourceContainer]: prev[sourceContainer].filter(i => i.id !== active.id) }));
            setPool(prev => [...prev, item]);
        } else {
            const item = content[sourceContainer]?.find(i => i.id === active.id);
            if (!item) return;
            setContent(prev => ({
                ...prev,
                [sourceContainer]: prev[sourceContainer].filter(i => i.id !== active.id),
                [targetContainer]: [...(prev[targetContainer] || []), item]
            }));
        }
    }, [pool, content, listType, typeConfig, toListItem]);

    const changeRankingSize = delta => {
        const current = Number(typeConfig.max_items) || DEFAULT_TIER_CONFIG.ranking.max_items;
        const next = Math.max(1, Math.min(30, current + delta));
        if (next === current) return;
        if (next < current) {
            const removed = Array.from({ length: current - next }, (_, offset) => content[`r${next + offset}`]?.[0]).filter(Boolean);
            setPool(items => [...items, ...removed]);
            setContent(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => !/^r\d+$/.test(key) || Number(key.slice(1)) < next)));
        } else {
            setContent(previous => ({
                ...previous,
                ...Object.fromEntries(Array.from({ length: next - current }, (_, offset) => [`r${current + offset}`, []])),
            }));
        }
        setTypeConfig(previous => ({ ...previous, max_items: next }));
    };

    const changeStandaloneType = nextType => {
        const config = nextType === 'alignment' ? createAlignmentConfig() : JSON.parse(JSON.stringify(DEFAULT_TIER_CONFIG[nextType]));
        const allItems = [...pool, ...Object.values(content || {}).flatMap(value => Array.isArray(value) ? value.filter(Boolean) : value ? [value] : [])];
        const seen = new Set();
        setPool(allItems.filter(item => {
            const key = item?.id || item?.name;
            if (!key || seen.has(String(key))) return false;
            seen.add(String(key));
            return true;
        }));
        setListType(nextType);
        setTypeConfig(config);
        if (nextType === 'alignment') setContent(alignmentToEditor(config));
        else if (nextType === 'tierlist') setContent(Object.fromEntries(config.tiers.map(tier => [tier.id, []])));
        else if (nextType === 'grid') setContent(Object.fromEntries(config.cells.map((_, index) => [`c${index}`, []])));
        else setContent(Object.fromEntries(Array.from({ length: config.max_items }, (_, index) => [`r${index}`, []])));
    };

    // The list editor also owns the structure for lists created without a template.
    // Keep template-backed lists editable while they are being created, and allow
    // existing standalone lists to retain that flexibility when edited later.
    const isEditableTemplateTierlist = Boolean(listType === 'tierlist' && (!id || !template?.id));
    const isEditableStandaloneGrid = Boolean(listType === 'grid' && (!id || !template?.id));
    const isEditableStandaloneAlignment = listType === 'alignment' && !linkedTemplateId;
    const AlignmentSurface = isEditableStandaloneAlignment ? AlignmentConfigEditor : AlignmentBoard;

    const updateAlignmentConfig = nextConfig => {
        const next = reconcileAlignmentContent(content, nextConfig);
        setPool(previous => {
            const known = new Set(previous.map(item => String(item.id)));
            return [...previous, ...next.removed.filter(item => {
                if (known.has(String(item.id))) return false;
                known.add(String(item.id));
                return true;
            })];
        });
        setContent(next.content);
        setTypeConfig(nextConfig);
    };

    const updateGridCell = (cellIndex, updates) => {
        setTypeConfig(previous => ({
            ...previous,
            cells: (previous.cells || []).map((cell, index) => index === cellIndex ? { ...cell, ...updates } : cell),
        }));
    };

    const addGridCell = () => {
        const cells = typeConfig.cells || [];
        const cell = { id: `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, label: `Grid ${cells.length + 1}` };
        setTypeConfig(previous => ({ ...previous, cells: [...(previous.cells || []), cell] }));
        setContent(previous => ({ ...previous, [`c${cells.length}`]: [] }));
    };

    // Botón ✕ de una casilla: si tiene algo, lo quita (vuelve a la biblioteca); si está vacía, elimina la casilla.
    const clearOrRemoveGridCell = index => {
        const item = content?.[`c${index}`]?.[0];
        if (!item) return removeGridCell(index);
        setContent(previous => ({ ...previous, [`c${index}`]: [] }));
        setPool(previous => previous.some(entry => String(entry.id) === String(item.id)) ? previous : [...previous, item]);
    };

    const removeGridCell = removedIndex => {
        const cells = typeConfig.cells || [];
        if (cells.length <= 1) return;
        if (removedIndex < 0 || removedIndex >= cells.length) return;
        const removedItem = content?.[`c${removedIndex}`]?.[0];
        if (removedItem) setPool(previous => previous.some(item => item.id === removedItem.id) ? previous : [...previous, removedItem]);
        setContent(previous => Object.fromEntries(cells.filter((_, index) => index !== removedIndex).map((_, index) => {
            const oldIndex = index < removedIndex ? index : index + 1;
            return [`c${index}`, previous[`c${oldIndex}`] || []];
        })));
        setTypeConfig(previous => ({ ...previous, cells: (previous.cells || []).filter((_, index) => index !== removedIndex) }));
    };

    const changeGridColumns = delta => {
        setTypeConfig(previous => ({ ...previous, columns: Math.max(2, Math.min(6, (Number(previous.columns) || 2) + delta)) }));
    };

    const updateTier = (tierId, updates) => {
        setTypeConfig(previous => ({
            ...previous,
            tiers: (previous.tiers || []).map(tier => tier.id === tierId ? { ...tier, ...updates } : tier),
        }));
    };

    const moveTier = (tierId, direction) => {
        setTypeConfig(previous => {
            const tiers = [...(previous.tiers || [])];
            const currentIndex = tiers.findIndex(tier => tier.id === tierId);
            const nextIndex = currentIndex + direction;
            if (currentIndex < 0 || nextIndex < 0 || nextIndex >= tiers.length) return previous;
            [tiers[currentIndex], tiers[nextIndex]] = [tiers[nextIndex], tiers[currentIndex]];
            return { ...previous, tiers };
        });
    };

    const addTier = () => {
        if ((typeConfig.tiers || []).length >= 10) return;
        const tier = { id: `tier_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`, label: 'Nuevo', color: '#6b7280' };
        setTypeConfig(previous => (previous.tiers || []).length >= 10 ? previous : ({ ...previous, tiers: [...(previous.tiers || []), tier] }));
        setContent(previous => ({ ...previous, [tier.id]: [] }));
    };

    const removeTier = tierId => {
        if ((typeConfig.tiers || []).length <= 1) return;
        const items = content?.[tierId] || [];
        setPool(previous => [...previous, ...items.filter(item => !previous.some(existing => existing.id === item.id))]);
        setContent(previous => {
            const next = { ...previous };
            delete next[tierId];
            return next;
        });
        setTypeConfig(previous => ({ ...previous, tiers: (previous.tiers || []).filter(tier => tier.id !== tierId) }));
    };

    const handleGuestFinish = payload => {
        const draftKey = saveGuestListDraft({
            templateTitle: template?.title || '',
            baseTitle: title.trim(),
            editor: { title: title.trim(), listType, mediaType, typeConfig, content, pool, visibility, templateId: template?.id || linkedTemplateId || null },
            payload,
        });
        setGuestDraftKey(draftKey);
        setGuestFinishOpen(true);
    };

    const handleGuestRegister = () => {
        if (!guestDraftKey) return;
        requestGuestListRegistration(guestDraftKey);
        navigate(`/register?guestList=${encodeURIComponent(guestDraftKey)}`);
    };

    const handleGuestImageDownload = () => {
        if (!guestImageUrl) return;
        const link = document.createElement('a');
        link.href = guestImageUrl;
        link.download = `${(title || 'lista').trim().toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.png`;
        link.click();
    };

    // ── Save ──────────────────────────────────────────────────────────────────
    // (La pregunta de «¿convertir en plantilla?» se hace al publicar, en SharePage.)
    const handleSave = async () => {
        if (!title.trim()) { alert('Ponle un título a la lista'); return; }
        if (listType === 'tierlist' && (typeConfig.tiers || []).length > 10) {
            alert('Las tierlists pueden tener un máximo de 10 niveles. Elimina algunos para continuar.');
            return;
        }
        setSaving(true);
        try {
            let dbContent = content;
            if (listType === 'alignment') {
                validateAlignmentConfig(typeConfig);
                dbContent = alignmentToStored(typeConfig, content);
            } else if (listType === 'ranking') {
                dbContent = Array.from({ length: typeConfig.max_items }).map((_, i) => (content[`r${i}`] && content[`r${i}`][0]) || null);
            } else if (listType === 'grid') {
                dbContent = {};
                typeConfig.cells.forEach((_, i) => {
                    dbContent[`c${i}`] = (content[`c${i}`] && content[`c${i}`][0]) || null;
                });
            }
            // Lista libre hecha solo de personajes → lista de personajes (para filtrarlas en Descubrir).
            const catalogItems = Object.values(content || {}).flat().filter(item => String(item?.id || '').startsWith('catalog:'));
            const onlyCharacters = !template && listType !== 'ranking' && catalogItems.length > 0 && catalogItems.every(item => item.media_type === 'character');
            const rankingMediaType = onlyCharacters ? 'character' : listType === 'ranking' && !template
                ? dbContent.find(item => ['game', 'anime', 'manga'].includes(item?.media_type))?.media_type || mediaType
                : mediaType;
            const payload = {
                title: title.trim(),
                list_type: listType,
                media_type: rankingMediaType,
                type_config: typeConfig,
                content: dbContent,
                visibility,
                template_id: template?.id || linkedTemplateId || null,
                user_id: user?.id
            };
            if (!user) {
                setSaving(false);
                handleGuestFinish(payload);
                return;
            }
            if (!id) {
                const draftKey = publishDraftKey || (typeof crypto !== 'undefined' && crypto.randomUUID
                    ? crypto.randomUUID()
                    : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
                const draft = {
                    templateTitle: template?.title || '',
                    editor: {
                        title: title.trim(), listType, mediaType, typeConfig, content,
                        pool, visibility, templateId: template?.id || linkedTemplateId || null,
                    },
                    payload,
                };
                sessionStorage.setItem(`share-list-draft:${draftKey}`, JSON.stringify(draft));
                try { sessionStorage.removeItem(autosaveKey); } catch { /* nada */ }
                navigatePwaRoute(navigate, `/share?listDraft=${encodeURIComponent(draftKey)}`);
                return;
            }
            let savedList;
            if (id) {
                savedList = await updateList(id, payload);
            } else {
                savedList = await createList(payload);
                if (template?.id) await incrementTemplateUses(template.id);
            }
            navigatePwaRoute(navigate, `/lists/${savedList.id}`);
        } catch (err) {
            alert(err.message);
        } finally {
            setSaving(false);
        }
    };

    const totalItems = pool.length + (content ? Object.values(content).flat().filter(Boolean).length : 0);

    if (error) return <div className="cl-loading">Error: {error}</div>;
    if (!content) return (
        <div className="cl-loading">
            <div className="cl-loading-spinner" />
            <span>Cargando lista...</span>
        </div>
    );

    const isGrid = listType === 'grid';

    return (
        <div className="cl-page">

            {/* ══════════════════════════════════════════
                HEADER
            ══════════════════════════════════════════ */}
            <header className="cl-header">
                <div className="cl-header-left">
                    {user ? <Link to="/lists" className="editor-icon-back" aria-label="Volver a listas">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
                    </Link> : <button type="button" className="editor-icon-back" aria-label="Volver" onClick={() => navigateBackOrHome(navigate)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg></button>}

                    <div className="cl-title-area">
                        {user && !id && !templateId && !fromListId && !publishDraftKey && !standaloneType && (
                            <select className="cl-list-type-select" value={listType} onChange={event => changeStandaloneType(event.target.value)} aria-label="Tipo de lista">
                                <option value="tierlist">Tierlist</option>
                                <option value="grid">Cuadrícula</option>
                                <option value="ranking">Ranking</option>
                                <option value="alignment">Alineamiento</option>
                            </select>
                        )}
                        {editingTitle ? (
                            <input
                                className="cl-title-input"
                                type="text"
                                autoFocus
                                placeholder="Título de la lista..."
                                value={title}
                                onChange={e => setTitle(e.target.value)}
                                onBlur={() => setEditingTitle(false)}
                                onKeyDown={e => e.key === 'Enter' && setEditingTitle(false)}
                                maxLength={80}
                            />
                        ) : (
                            <button
                                className={`cl-title-display${user ? '' : ' cl-guest-title'}`}
                                onClick={() => setEditingTitle(true)}
                                title="Editar título"
                            >
                                <span className="cl-title-text">{title || (user ? 'Sin título' : 'Lista sin título')}</span>
                                <span className="cl-title-pencil"><IconEdit /></span>
                            </button>
                        )}
                    </div>
                </div>

                <div className="cl-header-right">
                    <button className="cl-publish-btn" onClick={handleSave} disabled={saving}>
                        {saving ? (
                            <>
                                <div className="cl-save-spinner" style={{borderColor: 'rgba(255,255,255,0.2)', borderTopColor: '#fff'}} />
                                <span>{user ? 'Guardando...' : 'Preparando…'}</span>
                            </>
                        ) : (
                            <span>{saving ? 'Preparando…' : !user ? 'Terminar' : id ? 'Guardar cambios' : 'Continuar'}</span>
                        )}
                    </button>
                </div>
            </header>

            {/* ══════════════════════════════════════════
                WORKSPACE
            ══════════════════════════════════════════ */}
            <div className={`cl-workspace ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>

                {/* Un único DndContext para el editor y el buscador: los resultados se arrastran directos a la lista. */}
                <DndContext
                    sensors={sensors}
                    collisionDetection={pointerWithin}
                    onDragStart={handleDragStart}
                    onDragEnd={handleDragEnd}
                    onDragCancel={() => setActiveItem(null)}
                >
                {/* EDITOR */}
                <main className="cl-editor">
                        {/* TIERLIST */}
                        {listType === 'tierlist' && (
                            <div className="cl-tierlist">
                                {typeConfig.tiers?.map((tier, index) => (
                                    <TierRow
                                        key={tier.id}
                                        tier={tier}
                                        items={content[tier.id] || []}
                                        editable={isEditableTemplateTierlist}
                                        onLabelChange={label => updateTier(tier.id, { label })}
                                        onColorChange={color => updateTier(tier.id, { color })}
                                        onRemove={() => removeTier(tier.id)}
                                        onMove={direction => moveTier(tier.id, direction)}
                                        canMoveUp={index > 0}
                                        canMoveDown={index < typeConfig.tiers.length - 1}
                                        canRemove={(typeConfig.tiers || []).length > 1}
                                    />
                                ))}
                                {isEditableTemplateTierlist && <button type="button" className="cl-add-tier-btn" onClick={addTier} disabled={(typeConfig.tiers || []).length >= 10}>
                                    {(typeConfig.tiers || []).length < 10 && <IconPlus />} {(typeConfig.tiers || []).length >= 10 ? 'Máximo de 10 tiers' : 'Añadir fila'}
                                </button>}
                            </div>
                        )}

                        {/* RANKING */}
                        {listType === 'ranking' && (
                            <>
                            {!template && <div className="cl-ranking-count-control" aria-label="Cantidad de puestos">
                                <span>Puestos</span>
                                <button type="button" onClick={() => changeRankingSize(-1)} disabled={(typeConfig.max_items || 10) <= 1} aria-label="Quitar un puesto">−</button>
                                <strong>{typeConfig.max_items || 10}</strong>
                                <button type="button" onClick={() => changeRankingSize(1)} disabled={(typeConfig.max_items || 10) >= 30} aria-label="Añadir un puesto">+</button>
                            </div>}
                            <div className="cl-ranking-stack">
                                {Array.from({ length: typeConfig.max_items || 10 }).map((_, i) => (
                                    <div key={i} className={`cl-ranking-row top-${i}`}>
                                        <div className="cl-ranking-badge">{i + 1}</div>
                                        <div className="cl-ranking-slot">
                                        <DropZone
                                            id={`r${i}`}
                                            items={content[`r${i}`] || []}
                                            isRanking
                                            onEmptyClick={() => {
                                                setRankingSlotTarget(`r${i}`);
                                                setActiveTab('search');
                                                setSearchQuery('');
                                                setSidebarCollapsed(false);
                                                setIsMobileSearchOpen(window.matchMedia('(max-width: 900px)').matches);
                                            }}
                                        />
                                        </div>
                                    </div>
                                ))}
                            </div>
                            </>
                        )}

                        {listType === 'alignment' && <section aria-label="Rellenar alineamiento">
                            <AlignmentSurface config={typeConfig} onChange={updateAlignmentConfig} content={content} renderCell={cell => <AlignmentEditCell cell={cell}
                                onPick={() => { setModalTarget(cell.id); setActiveTab(pool.length ? 'pool' : 'search'); setSearchQuery(''); }}
                                onRemove={() => replaceAlignmentItem(cell.id, null)}
                                onMove={(source, direction) => {
                                    const cells = alignmentCells(typeConfig);
                                    const index = cells.findIndex(value => value.id === source);
                                    const columns = typeConfig.axes.x.entries.length;
                                    const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[direction];
                                    if ((direction === 'ArrowLeft' && index % columns === 0) || (direction === 'ArrowRight' && index % columns === columns - 1)) return;
                                    const target = cells[index + offset];
                                    if (target) {
                                        setContent(previous => moveAlignmentItem(typeConfig, previous, source, target.id));
                                        window.requestAnimationFrame(() => document.getElementById(`alignment-pick-${target.id}`)?.focus());
                                    }
                                }} />}/>
                        </section>}

                        {/* GRID */}
                        {isGrid && (
                            <>
                                {isEditableStandaloneGrid && <div className="cl-grid-structure-controls" aria-label="Ajustes del grid">
                                    <span>Columnas</span>
                                    <button type="button" onClick={() => changeGridColumns(-1)} disabled={(typeConfig.columns || 2) <= 2} aria-label="Quitar una columna">−</button>
                                    <strong>{typeConfig.columns || 2}</strong>
                                    <button type="button" onClick={() => changeGridColumns(1)} disabled={(typeConfig.columns || 2) >= 6} aria-label="Añadir una columna">+</button>
                                </div>}
                                <div
                                    className="cl-grid-cells"
                                    style={{ gridTemplateColumns: `repeat(${typeConfig.columns || 2}, minmax(0, 1fr))`, maxWidth: `${(typeConfig.columns || 2) * 120}px` }}
                                >
                                    {typeConfig.cells?.map((cell, i) => (
                                        <div key={cell.id || i} className="cl-grid-cell">
                                            <div className="cl-grid-drop-wrapper">
                                                <DropZone id={`c${i}`} items={content[`c${i}`] || []} />
                                            </div>
                                            {(() => {
                                                const filled = Boolean(content[`c${i}`]?.[0]);
                                                if (!filled && !isEditableStandaloneGrid) return null;
                                                const label = cell.label || `Grid ${i + 1}`;
                                                return <button type="button" className="cl-grid-remove-cell" onClick={() => clearOrRemoveGridCell(i)}
                                                    disabled={!filled && (typeConfig.cells || []).length <= 1}
                                                    aria-label={filled ? `Quitar el contenido de ${label}` : `Eliminar ${label}`} title={filled ? 'Quitar contenido' : 'Eliminar grid'}><IconX /></button>;
                                            })()}
                                            <div className="cl-grid-label">
                                                {isEditableStandaloneGrid
                                                    ? <textarea aria-label={`Texto de ${cell.label || `Grid ${i + 1}`}`} value={cell.label || ''} onChange={event => updateGridCell(i, { label: event.target.value })} placeholder="Etiqueta..." rows={2} />
                                                    : cell.label}
                                            </div>
                                        </div>
                                    ))}
                                    {isEditableStandaloneGrid && <button type="button" className="cl-grid-add-cell" onClick={addGridCell} aria-label="Añadir grid" title="Añadir grid"><IconPlus /></button>}
                                </div>
                            </>
                        )}

                        {/* POOL */}
                        <div className="cl-pool-section">
                            <div className="cl-pool-separator"></div>
                            <div className="cl-pool-header">
                                <span className="cl-pool-title">Biblioteca</span>
                                <span className="cl-pool-count">{pool.length}</span>
                            </div>
                                <div className="cl-mobile-pool-actions">
                                    <button
                                        className="cl-pool-add-btn"
                                        onClick={() => {
                                            setIsMobileSearchOpen(true);
                                            setSidebarCollapsed(false);
                                        }}
                                    >
                                        <IconPlus />
                                        <span>Añadir a la lista</span>
                                    </button>
                                </div>
                                <DropZone 
                                    id="pool" 
                                    items={pool} 
                                    isPool 
                                    onRemoveItem={(id) => setPool(prev => prev.filter(i => i.id !== id))} 
                                />
                            </div>

                        <DragOverlay dropAnimation={dragFromSearch ? null : { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }}>
                            {activeItem ? (
                                <div className="cl-drag-ghost">
                                    {activeItem.image_url
                                        ? <img src={activeItem.image_url} alt="" onError={e => e.target.style.display = 'none'} />
                                        : <div className="cl-drag-ghost-fallback" />
                                    }
                                </div>
                            ) : null}
                        </DragOverlay>
                </main>

                {/* SIDEBAR */}
                <>
                    <div className={`cl-mobile-backdrop ${isMobileSearchOpen ? 'is-open' : ''}`} onClick={() => setIsMobileSearchOpen(false)}></div>
                    <aside className={`cl-sidebar ${sidebarCollapsed ? 'collapsed' : ''} ${isMobileSearchOpen ? 'mobile-open' : ''}`}>
                        <div className="cl-sidebar-handle" onClick={() => setIsMobileSearchOpen(false)}></div>

                        {sidebarCollapsed && !isMobileSearchOpen && (
                            <button
                                className="cl-sidebar-rail-btn"
                                onClick={() => setSidebarCollapsed(false)}
                                title="Añadir elementos"
                            >
                                <IconPlus />
                                <span className="cl-sidebar-rail-label">Añadir</span>
                            </button>
                        )}

                        {(!sidebarCollapsed || isMobileSearchOpen) && (
                            <div className="cl-sidebar-inner">
                                <div className="cl-sidebar-header">
                                    <div className="cl-sidebar-title-group">
                                        <h3 className="cl-sidebar-title">Añadir elementos</h3>
                                    </div>
                                    <button
                                        className="cl-sidebar-close-btn"
                                        onClick={() => {
                                            setSidebarCollapsed(true);
                                            setIsMobileSearchOpen(false);
                                        }}
                                        title="Cerrar panel"
                                    >
                                        <span className="cl-sidebar-close-desktop"><IconChevronRight /></span>
                                        <span className="cl-sidebar-close-mobile"><IconX /></span>
                                    </button>
                                </div>

                                {/* Tabs */}
                                <div className="cl-sidebar-tabs">
                                    <button
                                        className={`cl-sidebar-tab ${activeTab === 'search' ? 'active' : ''}`}
                                        onClick={() => setActiveTab('search')}
                                    >
                                        <IconSearch />
                                        <span>Buscar</span>
                                    </button>
                                    <button
                                        className={`cl-sidebar-tab ${activeTab === 'custom' ? 'active' : ''}`}
                                        onClick={() => setActiveTab('custom')}
                                    >
                                        <IconPlus />
                                        <span>Personalizado</span>
                                    </button>
                                </div>

                                {/* Search tab */}
                                {activeTab === 'search' && sectionMode && !searchSection && <SearchSections onPick={section => { setSearchSection(section); setSearchQuery(''); }} />}
                                {activeTab === 'search' && (!sectionMode || searchSection) && (
                                    <>
                                        {sectionMode && <SectionBack section={searchSection} onBack={() => { setSearchSection(null); setSearchQuery(''); }} />}
                                        {sectionMode && searchSection === 'character' && <CharacterKindControl value={characterKind} onChange={setCharacterKind} />}
                                        {listType === 'ranking' && !template && <div className="cl-ranking-media-control in-search" role="group" aria-label="Filtrar la búsqueda por categoría">
                                            <button type="button" className={mediaType === 'game' ? 'active' : ''} aria-pressed={mediaType === 'game'} onClick={() => { setMediaType('game'); setSearchQuery(''); }}>Juegos</button>
                                            <button type="button" className={mediaType === 'anime' ? 'active' : ''} aria-pressed={mediaType === 'anime'} onClick={() => { setMediaType('anime'); setSearchQuery(''); }}>Anime</button><button type="button" className={mediaType === 'manga' ? 'active' : ''} aria-pressed={mediaType === 'manga'} onClick={() => { setMediaType('manga'); setSearchQuery(''); }}>Manga</button>
                                        </div>}
                                        <div className="cl-search-wrap">
                                            <span className="cl-search-icon"><IconSearch /></span>
                                            <input
                                                className="cl-search-input"
                                                type="text"
                                                placeholder={`Buscar ${searchLabel}…`}
                                                value={searchQuery}
                                                onChange={e => setSearchQuery(e.target.value)}
                                            />
                                            {searchQuery && (
                                                <button
                                                    className="cl-search-clear"
                                                    onClick={() => setSearchQuery('')}
                                                    type="button"
                                                    title="Limpiar búsqueda"
                                                >
                                                    <IconX />
                                                </button>
                                            )}
                                        </div>

                                        <div className="cl-results">
                                            {searchQuery.trim().length === 0 && !isSearching && searchResults.length > 0 && <div className="cl-results-heading">{searchSection === 'character' ? 'Más populares' : 'Más registradas'}</div>}
                                            <div className="cl-results-grid">
                                            {isSearching && Array.from({ length: 9 }, (_, index) => <div className="cl-result-skeleton" key={`result-skeleton-${index}`}><span/><i/><b/></div>)}
                                            {!isSearching && searchQuery.length < 2 && searchResults.length === 0 && (
                                                <div className="cl-results-empty">
                                                    <div className="cl-results-empty-icon-wrap">
                                                        <IconSearch />
                                                    </div>
                                                    <p>Busca tus favoritos</p>
                                                    <small>Escribe al menos 2 letras para buscar</small>
                                                </div>
                                            )}
                                            {!isSearching && searchQuery.length >= 2 && searchResults.length === 0 && (
                                                <div className="cl-results-empty">
                                                    <div className="cl-results-empty-icon-wrap">
                                                        <IconX />
                                                    </div>
                                                    <p>Sin resultados</p>
                                                    <small>Prueba con otro título o revisa la ortografía</small>
                                                </div>
                                            )}
                                            {!isSearching && searchResults.map(item => {
                                                const imgUrl = item.image_url || item.cover_url || item.cover?.url;
                                                const itemType = item.media_type || mediaType;
                                                const itemId = !template ? `catalog:${itemType}:${item.id}` : String(item.id);
                                                const isAdded = pool.some(p => p.id === itemId)
                                                    || Object.values(content || {}).flat().some(placed => String(placed?.id) === itemId);
                                                return (
                                                    <DraggableResult
                                                        key={itemId}
                                                        dragId={`search:${itemId}`}
                                                        searchItem={item}
                                                        className={`cl-result-item ${isAdded ? 'is-added' : ''}`}
                                                        onClick={() => !isAdded && handleAddToPool(item)}
                                                        disabled={isAdded}
                                                        title={isAdded ? item.name : `${item.name} · arrástralo a la lista o pulsa para añadirlo`}
                                                    >
                                                        <div className="cl-result-thumb">
                                                            {imgUrl
                                                                ? <img src={imgUrl} alt="" onError={e => e.target.style.display = 'none'} />
                                                                : <div className="cl-result-fallback"><IconSearch /></div>
                                                            }
                                                        </div>
                                                        <div className="cl-result-info">
                                                            <span className="cl-result-name">{item.name}</span>
                                                            <div className="cl-result-meta">
                                                                {itemType === 'character' ? <span className="cl-result-year">{item.source_title || 'Personaje'}</span> : !template && !sectionMode && <span className="cl-result-year">{{ game: 'Juego', anime: 'Anime', manga: 'Manga' }[itemType]}</span>}
                                                                {item.release_date && (
                                                                    <span className="cl-result-year">{item.release_date.substring(0, 4)}</span>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <div className={`cl-result-btn ${isAdded ? 'added' : ''}`}>
                                                            {isAdded ? <IconCheck /> : <IconPlus />}
                                                        </div>
                                                    </DraggableResult>
                                                );
                                            })}
                                            </div>
                                        </div>
                                    </>
                                )}

                                {/* Custom tab */}
                                {activeTab === 'custom' && (
                                    <div className="cl-custom-form">
                                        <CustomItemGroupsPicker userId={user?.id} onAddGroup={handleAddGroup} />
                                        {!customEntryOpen ? (
                                            <button type="button" className="cl-custom-entry-trigger" onClick={() => setCustomEntryOpen(true)}>
                                                <IconPlus /><span>Añadir elemento</span>
                                            </button>
                                        ) : (
                                            <div className="cl-custom-entry-form">
                                                <div className="cl-custom-entry-heading"><strong>Nuevo elemento</strong><button type="button" onClick={() => setCustomEntryOpen(false)} aria-label="Cerrar">×</button></div>
                                                <div className="cl-custom-field">
                                                    <label className="cl-custom-label">Nombre</label>
                                                    <input className="cl-custom-input" type="text" placeholder="Ej: Bloodborne, Evangelion..." value={customName} onChange={e => setCustomName(e.target.value)} />
                                                </div>
                                                <div className="cl-custom-field">
                                                    <label className="cl-custom-label">Imagen</label>
                                                    <input className="cl-custom-input" type="url" placeholder="https://ejemplo.com/portada.jpg" value={customImageUrl} onChange={e => setCustomImageUrl(e.target.value)} />
                                                </div>
                                                {customImageUrl && <div className="cl-custom-preview-card"><div className="cl-custom-preview"><img src={customImageUrl} alt="" onError={e => e.currentTarget.style.display = 'none'} /></div><span className="cl-custom-preview-name">{customName || 'Vista previa'}</span></div>}
                                                <button type="button" className="cl-custom-add-btn" onClick={() => {
                                                    if (!customName || !customImageUrl) return;
                                                    handleAddToPool({ id: `custom_${Date.now()}`, name: customName, image_url: customImageUrl });
                                                    setCustomName('');
                                                    setCustomImageUrl('');
                                                    setCustomEntryOpen(false);
                                                }} disabled={!customName || !customImageUrl}><IconPlus /><span>Añadir a la lista</span></button>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}
                    </aside>
                </>
                </DndContext>
            </div>

            {/* ══════════════════════════════════════════
                MODAL (grid)
            ══════════════════════════════════════════ */}
            {modalTarget && (
                <div className="cl-modal-overlay" onClick={() => setModalTarget(null)}>
                    <div className="cl-modal" onClick={e => e.stopPropagation()}>
                        <div className="cl-modal-header">
                            <h3>{modalTarget === 'pool' ? 'Añadir a la pool' : 'Seleccionar elemento'}</h3>
                            <button className="cl-modal-close" onClick={() => setModalTarget(null)}>
                                <IconX />
                            </button>
                        </div>

                        <div className="cl-modal-tabs">
                            {modalTarget !== 'pool' && pool.length > 0 && (
                                <button className={`cl-modal-tab ${activeTab === 'pool' ? 'active' : ''}`} onClick={() => setActiveTab('pool')}>
                                    Pool
                                </button>
                            )}
                            <button className={`cl-modal-tab ${activeTab === 'search' ? 'active' : ''}`} onClick={() => setActiveTab('search')}>
                                Buscar
                            </button>
                            <button className={`cl-modal-tab ${activeTab === 'custom' ? 'active' : ''}`} onClick={() => setActiveTab('custom')}>
                                Personalizado
                            </button>
                        </div>

                        <div className="cl-modal-body">
                            {activeTab === 'pool' && (
                                <div className="cl-modal-grid">
                                    {pool.map(item => (
                                        <button key={item.id} className="cl-modal-grid-item" onClick={() => handleModalItemSelect(item)}>
                                            {item.image_url
                                                ? <img src={item.image_url} alt={item.name} onError={e => e.target.style.display = 'none'} />
                                                : <div className="cl-result-fallback">{item.name}</div>
                                            }
                                            <div className="cl-modal-item-overlay">
                                                <span>{item.name}</span>
                                            </div>
                                        </button>
                                    ))}
                                </div>
                            )}

                            {activeTab === 'search' && sectionMode && !searchSection && <SearchSections onPick={section => { setSearchSection(section); setSearchQuery(''); }} />}
                            {activeTab === 'search' && (!sectionMode || searchSection) && (
                                <>
                                    {sectionMode && <SectionBack section={searchSection} onBack={() => { setSearchSection(null); setSearchQuery(''); }} />}
                                        {sectionMode && searchSection === 'character' && <CharacterKindControl value={characterKind} onChange={setCharacterKind} />}
                                    <div className="cl-search-wrap">
                                        <span className="cl-search-icon"><IconSearch /></span>
                                        <input
                                            className="cl-search-input"
                                            type="text"
                                            placeholder={`Buscar ${searchLabel}...`}
                                            value={searchQuery}
                                            onChange={e => setSearchQuery(e.target.value)}
                                        />
                                        {isSearching && <div className="cl-search-spinner" />}
                                    </div>
                                    <div className="cl-results modal-results">
                                        {!isSearching && searchQuery.length < 2 && (
                                            <p className="cl-search-hint">Escribe al menos 2 caracteres para buscar.</p>
                                        )}
                                        {!isSearching && searchResults.map(item => {
                                            const imgUrl = item.cover?.url || item.image_url;
                                            return (
                                                <button
                                                    key={item.id}
                                                    className="cl-result-item"
                                                    onClick={() => handleModalItemSelect(item)}
                                                    title={item.name}
                                                >
                                                    <div className="cl-result-thumb">
                                                        {imgUrl ? <img src={imgUrl} alt="" onError={e => e.target.style.display = 'none'} /> : <div className="cl-result-fallback" />}
                                                    </div>
                                                    <div className="cl-result-info">
                                                        <span className="cl-result-name">{item.name}</span>
                                                        {item.release_date && (
                                                            <span className="cl-result-year">{item.release_date.substring(0, 4)}</span>
                                                        )}
                                                    </div>
                                                    <div className="cl-result-btn">
                                                        <IconPlus />
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </>
                            )}

                            {activeTab === 'custom' && (
                                <div className="cl-custom-form">
                                    <div className="cl-custom-section-heading">
                                        <h4>Añadir un elemento</h4>
                                        <p>Incluye una imagen para identificarlo en la grid.</p>
                                    </div>
                                    <div className="cl-custom-field">
                                        <label className="cl-custom-label">Nombre</label>
                                        <input
                                            className="cl-custom-input"
                                            type="text"
                                            placeholder="Nombre del elemento"
                                            value={customName}
                                            onChange={e => setCustomName(e.target.value)}
                                        />
                                    </div>
                                    <div className="cl-custom-field">
                                        <label className="cl-custom-label">Imagen</label>
                                        <input
                                            className="cl-custom-input"
                                            type="url"
                                            placeholder="https://ejemplo.com/imagen.jpg"
                                            value={customImageUrl}
                                            onChange={e => setCustomImageUrl(e.target.value)}
                                        />
                                    </div>
                                    {customImageUrl && (
                                        <div className="cl-custom-preview-card">
                                            <div className="cl-custom-preview">
                                                <img src={customImageUrl} alt="" onError={e => e.currentTarget.style.display = 'none'} />
                                            </div>
                                            <span className="cl-custom-preview-name">{customName || 'Vista previa'}</span>
                                        </div>
                                    )}
                                    <button type="button" className="cl-custom-add-btn" onClick={handleAddCustom} disabled={!customName || !customImageUrl}>
                                        <IconPlus />
                                        Añadir
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            <GuestListShareDialog open={guestFinishOpen} onClose={() => setGuestFinishOpen(false)} title={title}
                imageUrl={guestImageUrl} imageLoading={guestImageLoading} imageError={guestImageError}
                filename={`${(title || 'lista').trim().toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.png`}
                onRegister={handleGuestRegister} />
            {guestFinishOpen && <div className="cl-guest-render-source" ref={guestPreviewRef} aria-hidden="true"><ListPostPreview list={guestPreviewList} /></div>}
        </div>
    );
}

// ─── Tier Row ─────────────────────────────────────────────────────────────────
function TierRow({ tier, items, editable = false, onLabelChange, onColorChange, onRemove, onMove, canMoveUp = true, canMoveDown = true, canRemove = false }) {
    const [isColorMenuOpen, setIsColorMenuOpen] = useState(false);
    const tierRowRef = useRef(null);
    useEffect(() => {
        if (!isColorMenuOpen) return;
        const closeOnOutsideClick = event => {
            if (!tierRowRef.current?.contains(event.target)) setIsColorMenuOpen(false);
        };
        const closeOnEscape = event => {
            if (event.key === 'Escape') setIsColorMenuOpen(false);
        };
        document.addEventListener('mousedown', closeOnOutsideClick);
        document.addEventListener('keydown', closeOnEscape);
        return () => {
            document.removeEventListener('mousedown', closeOnOutsideClick);
            document.removeEventListener('keydown', closeOnEscape);
        };
    }, [isColorMenuOpen]);
    return (
        <div className="cl-tier-row" ref={tierRowRef}>
            <div className="cl-tier-label" style={{ backgroundColor: tier.color }}>
                {editable
                    ? <TierLabelEditor className="cl-tier-label-input" aria-label={`Nombre del nivel ${tier.label}`} label={tier.label} style={{ fontSize: getTierLabelFontSize(tier.label) }} onChange={label => onLabelChange?.(label)} />
                    : <span className="cl-tier-text" style={{ fontSize: getTierLabelFontSize(tier.label) }}>{tier.label}</span>}
            </div>
            <DropZone id={tier.id} items={items} />
            {editable && <div className="cl-tier-controls" aria-label={`Controles del nivel ${tier.label}`}>
                <button type="button" className="cl-tier-control-btn" aria-label={`Editar color de ${tier.label}`} title="Color" onClick={() => setIsColorMenuOpen(open => !open)}><IconSettings /></button>
                <button type="button" className="cl-tier-control-btn" aria-label={`Subir ${tier.label}`} title="Subir nivel" disabled={!canMoveUp} onClick={() => onMove?.(-1)}><IconChevronUp /></button>
                <button type="button" className="cl-tier-control-btn" aria-label={`Bajar ${tier.label}`} title="Bajar nivel" disabled={!canMoveDown} onClick={() => onMove?.(1)}><IconChevronDown /></button>
            </div>}
            {editable && isColorMenuOpen && <div className="cl-tier-color-menu" onClick={event => event.stopPropagation()}>
                <div className="cl-tier-color-grid">{TIER_COLORS_PALETTE.map(color => <button key={color} type="button" className={`cl-tier-color-swatch${tier.color === color ? ' is-active' : ''}`} aria-label={`Elegir color ${color}`} title={color} style={{ backgroundColor: color }} onClick={() => onColorChange?.(color)} />)}</div>
                <label className="cl-tier-custom-color">Personalizado<input type="color" value={tier.color || '#6b7280'} aria-label="Color personalizado" onChange={event => onColorChange?.(event.target.value)} /></label>
                {canRemove && <button type="button" className="cl-tier-delete-action" onClick={() => { onRemove?.(); setIsColorMenuOpen(false); }}>Eliminar tier</button>}
            </div>}
        </div>
    );
}

// ─── Drop Zone ────────────────────────────────────────────────────────────────
function DropZone({ id, items, isPool, onRemoveItem, isRanking = false, onEmptyClick }) {
    const { setNodeRef, isOver } = useDroppable({ id });
    return (
        <div
            ref={setNodeRef}
            className={`cl-tier-drop ${isOver ? 'is-over' : ''} ${isPool ? 'is-pool' : ''} ${isRanking ? 'is-ranking' : ''}`}
        >
            <SortableContext id={id} items={items.map(i => i.id)} strategy={rectSortingStrategy}>
                {items.map(item => (
                    <SortableItem key={item.id} item={item} isRanking={isRanking} onRemove={onRemoveItem ? () => onRemoveItem(item.id) : null} />
                ))}
            </SortableContext>
            {items.length === 0 && isRanking && onEmptyClick && (
                <button type="button" className="cl-ranking-empty-select" onClick={onEmptyClick}>
                    <IconPlus />
                    <span>Elegir obra</span>
                </button>
            )}
            {items.length === 0 && isPool && (
                <span className="cl-drop-hint">
                    Los elementos añadidos aparecen aquí
                </span>
            )}
        </div>
    );
}

// ─── Sortable Item ────────────────────────────────────────────────────────────
function SortableItem({ item, onRemove, isRanking = false }) {
    const {
        attributes, listeners, setNodeRef,
        transform, transition, isDragging
    } = useSortable({ id: item.id });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.3 : 1,
    };

    return (
        <div
            ref={setNodeRef}
            style={style}
            {...attributes}
            {...listeners}
            className={`cl-item ${isRanking ? 'cl-item-ranking' : ''}${isCharacterItem(item) ? ' is-character' : ''}`}
            title={item.name}
        >
            {onRemove && (
                <button 
                    className="cl-item-remove" 
                    onClick={(e) => { e.stopPropagation(); onRemove(); }}
                    onPointerDown={(e) => e.stopPropagation()}
                >
                    <IconX />
                </button>
            )}
            {item.image_url
                ? <img src={item.image_url} alt={item.name} onError={e => e.target.style.display = 'none'} />
                : <div className={isRanking ? 'cl-ranking-cover-fallback' : 'cl-item-fallback'}>{isRanking ? item.name?.charAt(0) : item.name}</div>
            }
            {isRanking
                ? <span className="cl-ranking-name-view">{item.name}</span>
                : <div className="cl-item-overlay"><span className="cl-item-name">{item.name}</span></div>
            }
        </div>
    );
}
