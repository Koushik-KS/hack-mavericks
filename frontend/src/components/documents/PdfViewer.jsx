import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Document as PdfDocument, Page as PdfPage, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import {
  FiChevronLeft,
  FiChevronRight,
  FiLoader,
  FiMaximize2,
  FiMinimize2,
  FiRefreshCw,
  FiZoomIn,
  FiZoomOut,
} from 'react-icons/fi';
import { fetchDocumentPdfBuffer } from '../../services/documentService.js';
import { extractApiError } from '../../services/api.js';
import { AlertBanner } from '../common/AlertBanner.jsx';

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

export function PdfViewer({ documentId, initialPage = 1 }) {
  const containerRef = useRef(null);
  const canvasBoxRef = useRef(null);

  const [pdfData, setPdfData] = useState(null);
  const [isLoadingFile, setIsLoadingFile] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(initialPage || 1);
  const [pageInput, setPageInput] = useState(String(initialPage || 1));
  const [scale, setScale] = useState(1.0);
  const [fitWidth, setFitWidth] = useState(true);
  const [containerWidth, setContainerWidth] = useState(680);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const loadPdf = useCallback(async () => {
    if (!documentId) return;
    setIsLoadingFile(true);
    setLoadError('');
    setPdfData(null);

    try {
      const arrayBuffer = await fetchDocumentPdfBuffer(documentId);
      setPdfData(new Uint8Array(arrayBuffer));
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to load the original PDF document.');
      setLoadError(parsed.message);
    } finally {
      setIsLoadingFile(false);
    }
  }, [documentId]);

  useEffect(() => {
    loadPdf();
  }, [loadPdf]);

  useEffect(() => {
    if (initialPage && initialPage >= 1) {
      setCurrentPage(initialPage);
      setPageInput(String(initialPage));
    }
  }, [initialPage]);

  useEffect(() => {
    const el = canvasBoxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width - 32);
        if (w > 200) {
          setContainerWidth(w);
        }
      }
    });

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const fileProp = useMemo(() => (pdfData ? { data: pdfData } : null), [pdfData]);

  const goToPage = (target) => {
    const clamped = Math.min(Math.max(1, target), Math.max(1, numPages || 1));
    setCurrentPage(clamped);
    setPageInput(String(clamped));
  };

  const handlePageInputSubmit = (e) => {
    e.preventDefault();
    const parsed = Number(pageInput);
    if (!Number.isNaN(parsed)) {
      goToPage(Math.floor(parsed));
    } else {
      setPageInput(String(currentPage));
    }
  };

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && containerRef.current) {
        await containerRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial on restricted environments
    }
  };

  return (
    <div
      ref={containerRef}
      className="flex flex-col rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] overflow-hidden"
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D4BE9D] bg-[#F8EBD5] px-3 py-2.5">
        {/* Page Navigation */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => goToPage(currentPage - 1)}
            disabled={currentPage <= 1 || !numPages}
            aria-label="Previous PDF page"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] transition hover:border-[#BBA17B] hover:text-[#171411] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FiChevronLeft className="h-4 w-4" />
          </button>

          <form onSubmit={handlePageInputSubmit} className="flex items-center gap-1.5 text-xs">
            <input
              type="text"
              inputMode="numeric"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              aria-label="Current PDF page"
              className="h-8 w-12 rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] text-center text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none"
            />
            <span className="text-[#625644]">/ {numPages || '—'}</span>
          </form>

          <button
            type="button"
            onClick={() => goToPage(currentPage + 1)}
            disabled={!numPages || currentPage >= numPages}
            aria-label="Next PDF page"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] transition hover:border-[#BBA17B] hover:text-[#171411] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FiChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* Zoom & Fit Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setFitWidth(false);
              setScale((s) => Math.max(0.5, Number((s - 0.15).toFixed(2))));
            }}
            aria-label="Zoom out"
            title="Zoom out"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] transition hover:border-[#BBA17B] hover:text-[#171411]"
          >
            <FiZoomOut className="h-3.5 w-3.5" />
          </button>

          <span className="min-w-[46px] text-center text-xs text-[#171411]">
            {fitWidth ? 'Fit' : `${Math.round(scale * 100)}%`}
          </span>

          <button
            type="button"
            onClick={() => {
              setFitWidth(false);
              setScale((s) => Math.min(2.5, Number((s + 0.15).toFixed(2))));
            }}
            aria-label="Zoom in"
            title="Zoom in"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] transition hover:border-[#BBA17B] hover:text-[#171411]"
          >
            <FiZoomIn className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setFitWidth((prev) => !prev);
              setScale(1.0);
            }}
            className={`h-8 rounded-lg border px-2.5 text-xs font-medium transition ${
              fitWidth
                ? 'border-violet-500/45 bg-violet-500/15 text-violet-800'
                : 'border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] hover:text-[#171411]'
            }`}
          >
            Fit width
          </button>

          <button
            type="button"
            onClick={handleToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] transition hover:border-[#BBA17B] hover:text-[#171411]"
          >
            {isFullscreen ? (
              <FiMinimize2 className="h-3.5 w-3.5" />
            ) : (
              <FiMaximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Viewer Body */}
      <div
        ref={canvasBoxRef}
        className={`flex justify-center overflow-auto bg-[#E9D7BA] p-4 ${
          isFullscreen ? 'flex-1' : 'max-h-[680px] min-h-[420px]'
        }`}
      >
        {isLoadingFile && (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-[#625644]">
            <FiLoader className="h-6 w-6 animate-spin text-violet-600" aria-hidden="true" />
            <span className="text-xs">Loading secure PDF document...</span>
          </div>
        )}

        {!isLoadingFile && loadError && (
          <div className="my-auto w-full max-w-md">
            <AlertBanner
              variant="error"
              message={loadError}
              action={
                <button
                  type="button"
                  onClick={loadPdf}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/15 px-2.5 py-1 text-xs font-medium text-rose-800 hover:bg-rose-500/25"
                >
                  <FiRefreshCw className="h-3 w-3" />
                  Retry
                </button>
              }
            />
          </div>
        )}

        {!isLoadingFile && !loadError && fileProp && (
          <PdfDocument
            file={fileProp}
            onLoadSuccess={({ numPages: loadedPages }) => {
              setNumPages(loadedPages);
              setCurrentPage((prev) => Math.min(Math.max(1, prev), loadedPages));
            }}
            onLoadError={() => {
              setLoadError('Unable to render this PDF in the viewer.');
            }}
            loading={
              <div className="flex flex-col items-center justify-center gap-2 py-16 text-[#625644]">
                <FiLoader className="h-6 w-6 animate-spin text-violet-600" aria-hidden="true" />
                <span className="text-xs">Rendering PDF pages...</span>
              </div>
            }
          >
            <PdfPage
              pageNumber={currentPage}
              width={fitWidth ? Math.min(containerWidth, 920) : undefined}
              scale={fitWidth ? 1 : scale}
              renderTextLayer
              renderAnnotationLayer
              className="shadow-lg shadow-[#625644]/20"
            />
          </PdfDocument>
        )}
      </div>
    </div>
  );
}
