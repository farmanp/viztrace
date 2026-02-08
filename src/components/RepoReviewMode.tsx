import { useState, useEffect, useRef, useCallback } from 'react';
import * as api from '../api';
import CodeEditor from './CodeEditor';
import type { ChangesResponse, ChangedFile, ChangedSymbol } from '../types';

type ViewMode = 'unified' | 'split';

interface FileContent {
    path: string;
    baseContent: string | null;
    headContent: string | null;
    status: 'M' | 'A' | 'D';
}

export default function RepoReviewMode() {
    const [repoPath, setRepoPath] = useState('');
    const [repoInfo, setRepoInfo] = useState<{ head_sha: string; default_branch: string } | null>(null);
    const [refs, setRefs] = useState<any>(null);
    const [baseRef, setBaseRef] = useState('');
    const [headRef, setHeadRef] = useState('');
    const [session, setSession] = useState<any>(null);
    const [changes, setChanges] = useState<ChangesResponse | null>(null);
    const [currentFile, setCurrentFile] = useState<FileContent | null>(null);
    const [viewMode, setViewMode] = useState<ViewMode>('split');
    const [activeSide, setActiveSide] = useState<'base' | 'head'>('head');
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);

    // Refs for scroll synchronization
    const baseEditorRef = useRef<any>(null);
    const headEditorRef = useRef<any>(null);
    const isScrolling = useRef(false);

    const handleOpenRepo = async () => {
        try {
            setLoading(true);
            setError(null);
            const info = await api.openRepo(repoPath);
            setRepoInfo(info);

            // Load refs
            const refsData = await api.listRefs(repoPath);
            setRefs(refsData);

            // Set default base ref
            setBaseRef(info.default_branch);
            setHeadRef(info.default_branch);

        } catch (err: any) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    const handleCreateSession = async () => {
        try {
            setLoading(true);
            setError(null);
            const sessionData = await api.createSession(repoPath, baseRef, headRef);
            setSession(sessionData);

            // Load changes
            const changesData = await api.getChanges(sessionData.session_id);
            setChanges(changesData);
        } catch (err: any) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    const handleViewFile = async (path: string, fileStatus: 'M' | 'A' | 'D' = 'M') => {
        if (!session) return;

        try {
            setLoading(true);
            setError(null);

            // Fetch both base and head content in parallel
            const [baseContent, headContent] = await Promise.all([
                // Don't fetch base for added files
                fileStatus === 'A'
                    ? Promise.resolve(null)
                    : api.getFile(session.session_id, 'base', path).catch(() => null),
                // Don't fetch head for deleted files
                fileStatus === 'D'
                    ? Promise.resolve(null)
                    : api.getFile(session.session_id, 'head', path).catch(() => null),
            ]);

            setCurrentFile({
                path,
                baseContent,
                headContent,
                status: fileStatus
            });
        } catch (err: any) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    // Scroll sync handler
    const handleEditorScroll = useCallback((source: 'base' | 'head', scrollTop: number) => {
        if (isScrolling.current) return;
        isScrolling.current = true;

        const targetRef = source === 'base' ? headEditorRef : baseEditorRef;
        if (targetRef.current) {
            targetRef.current.setScrollTop(scrollTop);
        }

        // Reset flag after a short delay
        setTimeout(() => {
            isScrolling.current = false;
        }, 50);
    }, []);

    const handleCleanup = async () => {
        if (!session) return;

        try {
            await api.cleanupSession(session.session_id);
            setSession(null);
            setCurrentFile(null);
        } catch (err: any) {
            setError(err.message);
        }
    };

    return (
        <div className="repo-review-mode">
            <div className="repo-controls">
                <h2>Repository Code Review</h2>

                {!repoInfo && (
                    <div className="repo-open-section">
                        <input
                            type="text"
                            value={repoPath}
                            onChange={(e) => setRepoPath(e.target.value)}
                            placeholder="/absolute/path/to/repo"
                            className="repo-path-input"
                        />
                        <button onClick={handleOpenRepo} disabled={loading || !repoPath}>
                            Open Repo
                        </button>
                    </div>
                )}

                {repoInfo && !session && (
                    <div className="ref-selection-section">
                        <div className="repo-info">
                            <p><strong>HEAD:</strong> {repoInfo.head_sha.slice(0, 8)}</p>
                            <p><strong>Default Branch:</strong> {repoInfo.default_branch}</p>
                        </div>

                        <div className="ref-selectors">
                            <div>
                                <label>Base Ref:</label>
                                <select value={baseRef} onChange={(e) => setBaseRef(e.target.value)}>
                                    {refs?.branches.map((b: any) => (
                                        <option key={b.name} value={b.name}>{b.name}</option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label>Head Ref:</label>
                                <select value={headRef} onChange={(e) => setHeadRef(e.target.value)}>
                                    {refs?.branches.map((b: any) => (
                                        <option key={b.name} value={b.name}>{b.name}</option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <button onClick={handleCreateSession} disabled={loading}>
                            Create Session
                        </button>
                    </div>
                )}

                {session && (
                    <div className="session-section">
                        <div className="session-info">
                            <p><strong>Session ID:</strong> {session.session_id}</p>
                            <p><strong>Base:</strong> {session.base_sha.slice(0, 8)} → <strong>Head:</strong> {session.head_sha.slice(0, 8)}</p>
                        </div>

                        <div className="file-actions">
                            <button onClick={handleCleanup} className="cleanup-btn">
                                Cleanup Session
                            </button>
                        </div>
                    </div>
                )}

                {error && <div className="error-message">{error}</div>}
            </div>

            {session && (
                <div className="review-layout">
                    <div className="changes-sidebar">
                        <h3>Changed Files</h3>
                        {changes?.changed_files.length === 0 && <p className="no-changes">No Python changes detected.</p>}
                        <div className="file-list">
                            {changes?.changed_files.map((file) => (
                                <div key={file.path} className="file-item">
                                    <div className="file-item-header">
                                        <span className={`status-tag status-${file.status.toLowerCase()}`}>
                                            {file.status}
                                        </span>
                                        <span className="file-path" onClick={() => handleViewFile(file.path, file.status)}>
                                            {file.path}
                                        </span>
                                    </div>
                                    {file.changed_symbols.length > 0 && (
                                        <div className="symbol-list">
                                            {file.changed_symbols.map((symbol) => (
                                                <div
                                                    key={symbol.qualified_name}
                                                    className={`symbol-item type-${symbol.change_type}`}
                                                    onClick={() => handleViewFile(file.path, file.status)}
                                                >
                                                    <span className="symbol-kind">{symbol.kind[0].toUpperCase()}</span>
                                                    <span className="symbol-name">{symbol.name}</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="review-main">
                        {currentFile ? (
                            <div className="file-viewer">
                                <div className="file-header">
                                    <h3>{currentFile.path}</h3>
                                    <div className="view-controls">
                                        <div className="view-mode-toggle">
                                            <button
                                                className={viewMode === 'split' ? 'active' : ''}
                                                onClick={() => setViewMode('split')}
                                                title="Side-by-side view"
                                            >
                                                Split
                                            </button>
                                            <button
                                                className={viewMode === 'unified' ? 'active' : ''}
                                                onClick={() => setViewMode('unified')}
                                                title="Single file view"
                                            >
                                                Unified
                                            </button>
                                        </div>
                                        {viewMode === 'unified' && (
                                            <div className="side-toggle">
                                                <button
                                                    className={activeSide === 'base' ? 'active' : ''}
                                                    onClick={() => setActiveSide('base')}
                                                    disabled={currentFile.status === 'A'}
                                                >
                                                    Base
                                                </button>
                                                <button
                                                    className={activeSide === 'head' ? 'active' : ''}
                                                    onClick={() => setActiveSide('head')}
                                                    disabled={currentFile.status === 'D'}
                                                >
                                                    Head
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {viewMode === 'split' ? (
                                    <div className="split-editor-container">
                                        <div className="split-pane base-pane">
                                            <div className="pane-header">
                                                <span className="pane-label">Base</span>
                                                <span className="pane-sha">{session?.base_sha?.slice(0, 8)}</span>
                                            </div>
                                            <div className="pane-editor">
                                                {currentFile.baseContent !== null ? (
                                                    <CodeEditor
                                                        value={currentFile.baseContent}
                                                        onChange={() => { }}
                                                        activeLine={null}
                                                        readOnly={true}
                                                        editorRef={baseEditorRef}
                                                        onScroll={(scrollTop) => handleEditorScroll('base', scrollTop)}
                                                    />
                                                ) : (
                                                    <div className="file-not-exists">
                                                        <p>File does not exist in base</p>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                        <div className="split-divider" />
                                        <div className="split-pane head-pane">
                                            <div className="pane-header">
                                                <span className="pane-label">Head</span>
                                                <span className="pane-sha">{session?.head_sha?.slice(0, 8)}</span>
                                            </div>
                                            <div className="pane-editor">
                                                {currentFile.headContent !== null ? (
                                                    <CodeEditor
                                                        value={currentFile.headContent}
                                                        onChange={() => { }}
                                                        activeLine={null}
                                                        readOnly={true}
                                                        editorRef={headEditorRef}
                                                        onScroll={(scrollTop) => handleEditorScroll('head', scrollTop)}
                                                    />
                                                ) : (
                                                    <div className="file-not-exists">
                                                        <p>File was deleted</p>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="editor-container">
                                        <CodeEditor
                                            value={(activeSide === 'base' ? currentFile.baseContent : currentFile.headContent) ?? ''}
                                            onChange={() => { }}
                                            activeLine={null}
                                            readOnly={true}
                                        />
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="empty-state">
                                <p>Select a file or symbol from the sidebar to start reviewing.</p>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
