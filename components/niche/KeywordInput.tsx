import React, { useState } from 'react';
import { Search, X } from 'lucide-react';
import { MAX_KEYWORDS, splitKeywords } from '../../services/nicheService';

/** Tag-style keyword box: Enter or comma adds a keyword; Enter on an empty box starts the search. */
export const KeywordInput: React.FC<{ value: string; onChange: (v: string) => void; onSubmit: () => void; disabled?: boolean }> = ({ value, onChange, onSubmit, disabled }) => {
    const [draft, setDraft] = useState('');
    const tags = splitKeywords(value);
    const commit = (text: string) => {
        const add = splitKeywords(text);
        if (!add.length) return false;
        onChange(splitKeywords([...tags, ...add].join(',')).join(', '));
        setDraft('');
        return true;
    };
    const remove = (t: string) => onChange(tags.filter(x => x !== t).join(', '));
    return (
        <div className="flex-1 flex flex-wrap items-center gap-1.5 p-1.5 pl-9 relative rounded-lg bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 min-h-[42px]">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            {tags.map(t => (
                <span key={t} className="flex items-center gap-1 px-2 py-1 rounded-md bg-primary/10 text-primary text-sm">
                    {t}<button onClick={() => remove(t)} disabled={disabled} className="opacity-60 hover:opacity-100"><X size={12} /></button>
                </span>
            ))}
            <input
                value={draft}
                disabled={disabled || tags.length >= MAX_KEYWORDS}
                onChange={e => { const v = e.target.value; if (/[,;]/.test(v)) commit(v); else setDraft(v); }}
                onPaste={e => { const v = e.clipboardData.getData('text'); if (/[,;\n]/.test(v)) { e.preventDefault(); commit(v); } }}
                onKeyDown={e => {
                    if (e.key === 'Enter') { e.preventDefault(); if (!commit(draft)) onSubmit(); }
                    else if (e.key === 'Backspace' && !draft && tags.length) remove(tags[tags.length - 1]);
                }}
                onBlur={() => commit(draft)}
                placeholder={tags.length ? (tags.length >= MAX_KEYWORDS ? `Tối đa ${MAX_KEYWORDS} từ khóa` : 'Thêm từ khóa…') : 'Gõ từ khóa rồi Enter (gõ tiếng Việt được). VD: lịch sử cổ đại ↵ đế chế La Mã ↵ bí ẩn kim tự tháp'}
                className="flex-1 min-w-[160px] bg-transparent outline-none text-sm py-1"
            />
        </div>
    );
};
