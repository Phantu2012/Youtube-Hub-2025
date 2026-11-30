import React from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { visit } from 'unist-util-visit';

// Renders an SOP written in markdown. Every "[ ]" / "[x]" (task lists and table cells alike)
// becomes a numbered checkbox the reader can tick.

export const slugify = (s: string) =>
    'sec-' + s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

const CHECK_RE = /(\[(?: |x|X)\])/;

const rehypeSop = () => (tree: any) => {
    let idx = 0;
    visit(tree, (node: any, index: number | undefined, parent: any) => {
        if (!parent || index === undefined) return;
        // Raw HTML: only <br> is kept, everything else is shown as plain text (no script injection).
        if (node.type === 'raw') {
            const isBr = /^<br\s*\/?>$/i.test(String(node.value).trim());
            parent.children.splice(index, 1, isBr ? { type: 'element', tagName: 'br', properties: {}, children: [] } : { type: 'text', value: String(node.value) });
            return index + 1;
        }
        if (node.type === 'element' && node.tagName === 'input' && node.properties?.type === 'checkbox') {
            node.properties.dataIdx = idx++;
            return;
        }
        if (node.type === 'text' && CHECK_RE.test(node.value) && parent.tagName !== 'code' && parent.tagName !== 'pre') {
            const parts = String(node.value).split(CHECK_RE).filter(p => p !== '');
            const children = parts.map(p => /^\[( |x|X)\]$/.test(p)
                ? { type: 'element', tagName: 'input', properties: { type: 'checkbox', checked: p !== '[ ]', dataIdx: idx++ }, children: [] }
                : { type: 'text', value: p });
            parent.children.splice(index, 1, ...children);
            return index + children.length;
        }
    });
};

export const countCheckboxes = (md: string) =>
    (md.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '').replace(/\\([\[\]])/g, '$1').match(/\[(?: |x|X)\]/g) || []).length;

export const extractHeadings = (md: string) =>
    md.split('\n')
        .map(l => /^(#{1,3})\s+(.+?)\s*#*$/.exec(l))
        .filter(Boolean)
        .map(m => ({ level: m![1].length, text: m![2].replace(/[*_`]/g, ''), id: slugify(m![2].replace(/[*_`]/g, '')) }));

const textOf = (children: React.ReactNode): string =>
    React.Children.toArray(children).map(c => (typeof c === 'string' || typeof c === 'number') ? String(c) : (c as any)?.props ? textOf((c as any).props.children) : '').join('');

interface Props {
    content: string;
    checks?: Record<string, boolean>;
    onToggle?: (idx: number, value: boolean) => void; // undefined = read-only
}

export const GuideMarkdown: React.FC<Props> = ({ content, checks, onToggle }) => {
    const heading = (Tag: 'h1' | 'h2' | 'h3', cls: string) => ({ children }: any) =>
        <Tag id={slugify(textOf(children))} className={`${cls} scroll-mt-24`}>{children}</Tag>;

    return (
        <div className="text-[15px] leading-relaxed space-y-3 sop-body">
            <Markdown
                remarkPlugins={[remarkGfm]}
                remarkRehypeOptions={{ allowDangerousHtml: true }}
                rehypePlugins={[rehypeSop]}
                components={{
                    h1: heading('h1', 'text-2xl font-bold mt-6 mb-2'),
                    h2: heading('h2', 'text-xl font-bold mt-8 mb-2 pb-1 border-b border-gray-200 dark:border-gray-700 text-primary'),
                    h3: heading('h3', 'text-lg font-semibold mt-5 mb-1'),
                    p: ({ children }) => <p className="my-2">{children}</p>,
                    ul: ({ children, className }) => <ul className={`my-2 space-y-1 ${className?.includes('contains-task-list') ? 'list-none pl-1' : 'list-disc pl-6'}`}>{children}</ul>,
                    ol: ({ children }) => <ol className="my-2 space-y-1 list-decimal pl-6">{children}</ol>,
                    blockquote: ({ children }) => <blockquote className="my-3 p-3 rounded-lg border-l-4 border-yellow-500 bg-yellow-500/10">{children}</blockquote>,
                    a: ({ children, href }) => <a href={href} target="_blank" rel="noreferrer" className="text-primary underline">{children}</a>,
                    hr: () => <hr className="my-6 border-gray-200 dark:border-gray-700" />,
                    table: ({ children }) => <div className="my-4 overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700"><table className="min-w-full text-sm">{children}</table></div>,
                    thead: ({ children }) => <thead className="bg-primary/10">{children}</thead>,
                    th: ({ children }) => <th className="px-3 py-2 text-left font-semibold align-top whitespace-nowrap">{children}</th>,
                    td: ({ children }) => <td className="px-3 py-2 align-top border-t border-gray-200 dark:border-gray-700">{children}</td>,
                    code: ({ children }) => <code className="px-1 py-0.5 rounded bg-light-bg dark:bg-dark-bg text-[13px]">{children}</code>,
                    input: ({ node, checked }: any) => {
                        const idx = Number(node?.properties?.dataIdx ?? -1);
                        const value = checks && String(idx) in checks ? !!checks[String(idx)] : !!checked;
                        return (
                            <input type="checkbox" checked={value} disabled={!onToggle}
                                   onChange={e => onToggle?.(idx, e.target.checked)}
                                   className="w-4 h-4 mr-1.5 align-[-2px] accent-primary cursor-pointer disabled:cursor-default" />
                        );
                    },
                }}
            >
                {content}
            </Markdown>
        </div>
    );
};
