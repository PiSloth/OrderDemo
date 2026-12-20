import { useEffect } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';

function logClientAudit(auditContext, event) {
    if (!auditContext?.itemType || !auditContext?.itemIdentifier) return;
    axios.post('/api/v1/di/audit/client-event', {
        event,
        item_type: auditContext.itemType,
        item_identifier: String(auditContext.itemIdentifier),
    }).catch(() => {});
}

/**
 * Enforces browser-level Print and Copy protection when a Drive item's
 * effective permissions disallow printing or copying.
 */
export default function useDriveContentProtection({
    canPrint = true,
    canCopy = true,
    containerRef = null,
    auditContext = null,
} = {}) {
    useEffect(() => {
        if (canPrint) return undefined;

        const style = document.createElement('style');
        style.setAttribute('data-drive-no-print', 'true');
        style.textContent = '@media print { body * { visibility: hidden !important; } body::after { content: "Printing is disabled for this document."; visibility: visible; display: block; padding: 3rem; text-align: center; font-size: 16px; color: #334155; } }';
        document.head.appendChild(style);

        const onKeyDown = (event) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') {
                event.preventDefault();
                event.stopPropagation();
                toast.error('Printing is disabled for this item.');
                logClientAudit(auditContext, 'print_blocked');
            }
        };

        window.addEventListener('keydown', onKeyDown, true);
        return () => {
            window.removeEventListener('keydown', onKeyDown, true);
            style.remove();
        };
    }, [canPrint, auditContext?.itemType, auditContext?.itemIdentifier]);

    useEffect(() => {
        if (canCopy) return undefined;

        const target = containerRef?.current || document;
        const blockCopy = (event) => {
            // Allow copying inside explicit inputs/textareas outside protected area (e.g. comments)
            const el = event.target;
            if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
                return;
            }
            event.preventDefault();
            toast.error('Copying content is disabled for this item.');
            logClientAudit(auditContext, 'copy_blocked');
        };

        const onKeyDown = (event) => {
            if (!(event.ctrlKey || event.metaKey)) return;
            const key = event.key.toLowerCase();
            if (key === 'c' || key === 'x') {
                const el = event.target;
                if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
                    return;
                }
                event.preventDefault();
                toast.error('Copying content is disabled for this item.');
                logClientAudit(auditContext, 'copy_blocked');
            }
        };

        target.addEventListener('copy', blockCopy, true);
        target.addEventListener('cut', blockCopy, true);
        window.addEventListener('keydown', onKeyDown, true);

        return () => {
            target.removeEventListener('copy', blockCopy, true);
            target.removeEventListener('cut', blockCopy, true);
            window.removeEventListener('keydown', onKeyDown, true);
        };
    }, [canCopy, containerRef]);
}
