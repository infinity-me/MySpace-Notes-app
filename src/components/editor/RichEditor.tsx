import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextStyle,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  CheckSquare,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Indent,
  Italic,
  Link2,
  List,
  ListOrdered,
  Mic,
  Minus,
  Outdent,
  Palette,
  Quote,
  Redo2,
  Sparkles,
  Strikethrough,
  Type,
  Underline,
  Undo2,
  X,
} from 'lucide-react-native';
import {
  FontFamilyKey,
  InlineSpan,
  InlineStyle,
  RichBlock,
  RichBlockType,
  TextAlign,
} from '../../types/models';
import { blockPlainText, createBlock } from '../../utils/richText';
import { resolveFontFamily } from '../../theme/tokens';
import { useTheme } from '../../theme/ThemeContext';
import { MorphSurface } from '../common/MorphSurface';

interface RichEditorProps {
  blocks: RichBlock[];
  onChangeBlocks: (next: RichBlock[], recordHistory?: boolean) => void;
  baseTextColor: string;
  baseFontFamily?: FontFamilyKey;
  baseFontSize?: number;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  accentColor: string;
  readOnly?: boolean;
  onOpenVoiceTyping?: () => void;
  onCursorChange?: (cursor: { blockId: string; start: number; end: number }) => void;
}

const HIGHLIGHT_COLORS = [undefined, '#FFF3B0', '#D8F3DC', '#DCE8FF', '#FFD6E0', '#EADCF8'];
const TEXT_COLORS = [undefined, '#1E1F26', '#6D68B5', '#3E8473', '#C94256', '#B67236', '#FFFFFF'];

function applyInlineStyleToRange(
  spans: InlineSpan[],
  start: number,
  end: number,
  stylePatch: Partial<InlineStyle>,
  toggleKey?: keyof Pick<
    InlineStyle,
    'bold' | 'italic' | 'underline' | 'strikethrough'
  >,
): InlineSpan[] {
  const fullText = spans.map((s) => s.text).join('');
  if (fullText.length === 0) return spans;

  // Build per-character style array cleanly for exact non-lossy selection formatting
  const charStyles: InlineStyle[] = [];
  for (const sp of spans) {
    const st = sp.style ? { ...sp.style } : {};
    for (let i = 0; i < sp.text.length; i++) {
      charStyles.push({ ...st });
    }
  }

  const s = start === end ? 0 : Math.max(0, Math.min(start, end));
  const e = start === end ? fullText.length : Math.min(fullText.length, Math.max(start, end));
  if (s >= e) return spans;

  let nextToggleVal: boolean | undefined;
  if (toggleKey) {
    const allHave = charStyles.slice(s, e).every((st) => Boolean(st[toggleKey]));
    nextToggleVal = !allHave;
  }

  for (let i = s; i < e; i++) {
    charStyles[i] = {
      ...charStyles[i],
      ...stylePatch,
      ...(toggleKey ? { [toggleKey]: nextToggleVal } : {}),
    };
  }

  // Merge adjacent identical styles
  const merged: InlineSpan[] = [];
  for (let i = 0; i < fullText.length; i++) {
    const ch = fullText[i];
    const st = charStyles[i];
    const last = merged[merged.length - 1];
    if (last && JSON.stringify(last.style ?? {}) === JSON.stringify(st)) {
      last.text += ch;
    } else {
      merged.push({ text: ch, style: Object.keys(st).length > 0 ? st : undefined });
    }
  }
  return merged;
}

function updateBlockTextPreservingStyles(
  oldSpans: InlineSpan[],
  newText: string,
): InlineSpan[] {
  if (oldSpans.length <= 1) {
    return [{ text: newText, style: oldSpans[0]?.style }];
  }
  const oldFull = oldSpans.map((s) => s.text).join('');
  if (oldFull === newText) return oldSpans;
  // Find common prefix & suffix so formatting outside edited substring stays intact!
  let prefix = 0;
  const minLen = Math.min(oldFull.length, newText.length);
  while (prefix < minLen && oldFull[prefix] === newText[prefix]) prefix++;

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    oldFull[oldFull.length - 1 - suffix] === newText[newText.length - 1 - suffix]
  ) {
    suffix++;
  }

  const charStyles: InlineStyle[] = [];
  for (const sp of oldSpans) {
    const st = sp.style ? { ...sp.style } : {};
    for (let i = 0; i < sp.text.length; i++) charStyles.push(st);
  }

  const insertedLen = newText.length - prefix - suffix;
  const inheritStyle =
    prefix > 0
      ? charStyles[prefix - 1] ?? {}
      : charStyles[0] ?? {};

  const nextStyles: InlineStyle[] = [
    ...charStyles.slice(0, prefix),
    ...Array.from({ length: Math.max(0, insertedLen) }, () => ({ ...inheritStyle })),
    ...charStyles.slice(oldFull.length - suffix),
  ];

  const out: InlineSpan[] = [];
  for (let i = 0; i < newText.length; i++) {
    const st = nextStyles[i] ?? {};
    const last = out[out.length - 1];
    if (last && JSON.stringify(last.style ?? {}) === JSON.stringify(st)) {
      last.text += newText[i];
    } else {
      out.push({ text: newText[i], style: Object.keys(st).length > 0 ? st : undefined });
    }
  }
  return out.length > 0 ? out : [{ text: '' }];
}

export function RichEditor({
  blocks,
  onChangeBlocks,
  baseTextColor,
  baseFontFamily = 'system',
  baseFontSize = 16,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  accentColor,
  readOnly = false,
  onOpenVoiceTyping,
  onCursorChange,
}: RichEditorProps) {
  const { tokens } = useTheme();
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(
    blocks[0]?.id ?? null,
  );
  const [selection, setSelection] = useState<{ start: number; end: number }>({
    start: 0,
    end: 0,
  });
  const [toolbarPanel, setToolbarPanel] = useState<'main' | 'style' | 'block'>('main');
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkLabel, setLinkLabel] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const inputRefs = useRef<Record<string, React.ComponentRef<typeof TextInput> | null>>({});
  const lastFocusedRef = useRef<string | null>(blocks[0]?.id ?? null);

  useEffect(() => {
    if (!readOnly && lastFocusedRef.current && focusedBlockId === null && blocks[0]?.id) {
      setFocusedBlockId(blocks[0].id);
    }
  }, [readOnly, blocks, focusedBlockId]);

  const activeBlock = useMemo(
    () => blocks.find((b) => b.id === focusedBlockId) ?? blocks[0],
    [blocks, focusedBlockId],
  );

  const numberedMap = useMemo(() => {
    const map = new Map<string, number>();
    let n = 1;
    for (const b of blocks) {
      if (b.type === 'numbered') {
        map.set(b.id, n++);
      } else {
        n = 1;
      }
    }
    return map;
  }, [blocks]);

  const updateBlock = (
    blockId: string,
    updater: (b: RichBlock) => RichBlock,
    recordHistory = true,
  ) => {
    onChangeBlocks(
      blocks.map((b) => (b.id === blockId ? updater(b) : b)),
      recordHistory,
    );
  };

  const applyFormatToActive = (
    patch: Partial<InlineStyle>,
    toggleKey?: keyof Pick<InlineStyle, 'bold' | 'italic' | 'underline' | 'strikethrough'>,
  ) => {
    if (!activeBlock) return;
    Haptics.selectionAsync().catch(() => {});
    updateBlock(
      activeBlock.id,
      (b) => ({
        ...b,
        spans: applyInlineStyleToRange(
          b.spans,
          selection.start,
          selection.end,
          patch,
          toggleKey,
        ),
      }),
      true,
    );
  };

  const setActiveBlockType = (type: RichBlockType) => {
    if (!activeBlock) return;
    Haptics.selectionAsync().catch(() => {});
    if (type === 'divider') {
      const idx = blocks.findIndex((b) => b.id === activeBlock.id);
      const next = [...blocks];
      next.splice(idx + 1, 0, createBlock('divider', ''), createBlock('paragraph', ''));
      onChangeBlocks(next, true);
      return;
    }
    updateBlock(
      activeBlock.id,
      (b) => ({
        ...b,
        type: b.type === type ? 'paragraph' : type,
        checked: type === 'checklist' ? Boolean(b.checked) : undefined,
      }),
      true,
    );
  };

  const handleTextChange = (block: RichBlock, nextText: string) => {
    // Handle quick Enter split for checklists / bullets / numbered lists
    if (
      (block.type === 'checklist' || block.type === 'bullet' || block.type === 'numbered') &&
      nextText.includes('\n')
    ) {
      const parts = nextText.split('\n');
      const currentText = parts[0];
      const remainder = parts.slice(1).join('\n');
      const idx = blocks.findIndex((b) => b.id === block.id);
      const updatedCurrent: RichBlock = {
        ...block,
        spans: updateBlockTextPreservingStyles(block.spans, currentText),
      };
      const newBlock = createBlock(
        currentText.trim() === '' && remainder === '' ? 'paragraph' : block.type,
        remainder,
        { indent: block.indent, align: block.align },
      );
      const next = [...blocks];
      if (currentText.trim() === '' && remainder === '') {
        // Exit list on empty Enter
        next[idx] = createBlock('paragraph', '');
      } else {
        next[idx] = updatedCurrent;
        next.splice(idx + 1, 0, newBlock);
        setTimeout(() => {
          setFocusedBlockId(newBlock.id);
          inputRefs.current[newBlock.id]?.focus();
        }, 30);
      }
      onChangeBlocks(next, true);
      return;
    }

    updateBlock(
      block.id,
      (b) => ({
        ...b,
        spans: updateBlockTextPreservingStyles(b.spans, nextText),
      }),
      false,
    );
  };

  const handleKeyPress = (block: RichBlock, key: string) => {
    if (key === 'Backspace' && blockPlainText(block) === '' && blocks.length > 1) {
      if (block.type !== 'paragraph') {
        updateBlock(block.id, (b) => ({ ...b, type: 'paragraph', indent: 0 }), true);
        return;
      }
      const idx = blocks.findIndex((b) => b.id === block.id);
      if (idx > 0) {
        const prev = blocks[idx - 1];
        const next = blocks.filter((b) => b.id !== block.id);
        onChangeBlocks(next, true);
        setTimeout(() => {
          setFocusedBlockId(prev.id);
          inputRefs.current[prev.id]?.focus();
        }, 20);
      }
    }
  };

  const insertHyperlink = () => {
    if (!activeBlock || !linkUrl.trim()) return;
    const url = /^https?:\/\//i.test(linkUrl.trim())
      ? linkUrl.trim()
      : `https://${linkUrl.trim()}`;
    const label = linkLabel.trim() || url;
    updateBlock(
      activeBlock.id,
      (b) => ({
        ...b,
        spans: [
          ...b.spans.filter((s) => s.text.length > 0),
          {
            text: (blockPlainText(b).length > 0 ? ' ' : '') + label,
            style: { linkUrl: url, underline: true, textColor: accentColor },
          },
        ],
      }),
      true,
    );
    setLinkLabel('');
    setLinkUrl('');
    setLinkModalOpen(false);
  };

  const baseFont = resolveFontFamily(baseFontFamily);

  const renderFormattedChildren = (block: RichBlock, baseStyle: TextStyle) => {
    const linksInBlock = block.spans.filter((s) => s.style?.linkUrl);
    if (block.spans.length <= 1 && !block.spans[0]?.style) {
      return undefined;
    }
    return (
      <>
        {block.spans.map((sp, i) => {
          const st = sp.style;
          const spanFont = st?.fontFamily
            ? resolveFontFamily(st.fontFamily)
            : baseStyle.fontFamily;
          return (
            <Text
              key={i}
              style={{
                color: st?.textColor ?? baseStyle.color,
                backgroundColor: st?.highlightColor ?? st?.bgColor,
                fontWeight: st?.bold ? '700' : baseStyle.fontWeight,
                fontStyle: st?.italic ? 'italic' : baseStyle.fontStyle,
                textDecorationLine:
                  st?.underline && st?.strikethrough
                    ? 'underline line-through'
                    : st?.underline
                    ? 'underline'
                    : st?.strikethrough
                    ? 'line-through'
                    : block.type === 'checklist' && block.checked
                    ? 'line-through'
                    : 'none',
                fontSize: st?.fontSize ?? baseStyle.fontSize,
                fontFamily: spanFont,
              }}
            >
              {sp.text}
            </Text>
          );
        })}
        {linksInBlock.length > 0 ? null : null}
      </>
    );
  };

  return (
    <View style={styles.root}>
      {/* Formatting Toolbar (shown only in Write mode) */}
      {!readOnly && (
        <MorphSurface variant="pill" noPadding style={styles.toolbarWrap}>
        <View style={styles.toolbarMainRow}>
          {onOpenVoiceTyping && (
            <>
              <Pressable
                onPress={onOpenVoiceTyping}
                accessibilityLabel="Voice typing"
                style={[styles.voicePinBtn, { backgroundColor: tokens.accentSoft }]}
              >
                <Mic size={16} color={accentColor} />
                <Text style={{ color: accentColor, fontSize: 12, fontWeight: '700' }}>
                  Voice
                </Text>
              </Pressable>
              <View style={[styles.tbSep, { backgroundColor: tokens.divider }]} />
            </>
          )}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.toolbarScroll}
          keyboardShouldPersistTaps="always"
        >
          <Pressable
            onPress={onUndo}
            disabled={!canUndo}
            style={[styles.tbBtn, { opacity: canUndo ? 1 : 0.35 }]}
          >
            <Undo2 size={17} color={tokens.text} />
          </Pressable>
          <Pressable
            onPress={onRedo}
            disabled={!canRedo}
            style={[styles.tbBtn, { opacity: canRedo ? 1 : 0.35 }]}
          >
            <Redo2 size={17} color={tokens.text} />
          </Pressable>

          <View style={[styles.tbSep, { backgroundColor: tokens.divider }]} />

          <Pressable
            onPress={() => applyFormatToActive({}, 'bold')}
            style={styles.tbBtn}
          >
            <Bold size={17} color={tokens.text} />
          </Pressable>
          <Pressable
            onPress={() => applyFormatToActive({}, 'italic')}
            style={styles.tbBtn}
          >
            <Italic size={17} color={tokens.text} />
          </Pressable>
          <Pressable
            onPress={() => applyFormatToActive({}, 'underline')}
            style={styles.tbBtn}
          >
            <Underline size={17} color={tokens.text} />
          </Pressable>
          <Pressable
            onPress={() => applyFormatToActive({}, 'strikethrough')}
            style={styles.tbBtn}
          >
            <Strikethrough size={17} color={tokens.text} />
          </Pressable>

          <View style={[styles.tbSep, { backgroundColor: tokens.divider }]} />

          <Pressable
            onPress={() => setActiveBlockType('h1')}
            style={[
              styles.tbBtn,
              activeBlock?.type === 'h1' ? { backgroundColor: tokens.accentSoft } : null,
            ]}
          >
            <Heading1 size={17} color={activeBlock?.type === 'h1' ? accentColor : tokens.text} />
          </Pressable>
          <Pressable
            onPress={() => setActiveBlockType('h2')}
            style={[
              styles.tbBtn,
              activeBlock?.type === 'h2' ? { backgroundColor: tokens.accentSoft } : null,
            ]}
          >
            <Heading2 size={17} color={activeBlock?.type === 'h2' ? accentColor : tokens.text} />
          </Pressable>
          <Pressable
            onPress={() => setActiveBlockType('h3')}
            style={[
              styles.tbBtn,
              activeBlock?.type === 'h3' ? { backgroundColor: tokens.accentSoft } : null,
            ]}
          >
            <Heading3 size={17} color={activeBlock?.type === 'h3' ? accentColor : tokens.text} />
          </Pressable>

          <View style={[styles.tbSep, { backgroundColor: tokens.divider }]} />

          <Pressable
            onPress={() => setActiveBlockType('checklist')}
            style={[
              styles.tbBtn,
              activeBlock?.type === 'checklist' ? { backgroundColor: tokens.accentSoft } : null,
            ]}
          >
            <CheckSquare
              size={17}
              color={activeBlock?.type === 'checklist' ? accentColor : tokens.text}
            />
          </Pressable>
          <Pressable
            onPress={() => setActiveBlockType('bullet')}
            style={[
              styles.tbBtn,
              activeBlock?.type === 'bullet' ? { backgroundColor: tokens.accentSoft } : null,
            ]}
          >
            <List size={17} color={activeBlock?.type === 'bullet' ? accentColor : tokens.text} />
          </Pressable>
          <Pressable
            onPress={() => setActiveBlockType('numbered')}
            style={[
              styles.tbBtn,
              activeBlock?.type === 'numbered' ? { backgroundColor: tokens.accentSoft } : null,
            ]}
          >
            <ListOrdered
              size={17}
              color={activeBlock?.type === 'numbered' ? accentColor : tokens.text}
            />
          </Pressable>
          <Pressable
            onPress={() => setActiveBlockType('quote')}
            style={[
              styles.tbBtn,
              activeBlock?.type === 'quote' ? { backgroundColor: tokens.accentSoft } : null,
            ]}
          >
            <Quote size={17} color={activeBlock?.type === 'quote' ? accentColor : tokens.text} />
          </Pressable>
          <Pressable
            onPress={() => setActiveBlockType('code')}
            style={[
              styles.tbBtn,
              activeBlock?.type === 'code' ? { backgroundColor: tokens.accentSoft } : null,
            ]}
          >
            <Code2 size={17} color={activeBlock?.type === 'code' ? accentColor : tokens.text} />
          </Pressable>
          <Pressable onPress={() => setActiveBlockType('callout')} style={styles.tbBtn}>
            <Sparkles size={17} color={tokens.text} />
          </Pressable>
          <Pressable onPress={() => setActiveBlockType('divider')} style={styles.tbBtn}>
            <Minus size={17} color={tokens.text} />
          </Pressable>
          <Pressable onPress={() => setLinkModalOpen(true)} style={styles.tbBtn}>
            <Link2 size={17} color={tokens.text} />
          </Pressable>

          <View style={[styles.tbSep, { backgroundColor: tokens.divider }]} />

          <Pressable
            onPress={() => setToolbarPanel((p) => (p === 'style' ? 'main' : 'style'))}
            style={[
              styles.tbBtn,
              toolbarPanel === 'style' ? { backgroundColor: tokens.accentSoft } : null,
            ]}
          >
            <Palette size={17} color={toolbarPanel === 'style' ? accentColor : tokens.text} />
          </Pressable>
          <Pressable
            onPress={() => setToolbarPanel((p) => (p === 'block' ? 'main' : 'block'))}
            style={[
              styles.tbBtn,
              toolbarPanel === 'block' ? { backgroundColor: tokens.accentSoft } : null,
            ]}
          >
            <Type size={17} color={toolbarPanel === 'block' ? accentColor : tokens.text} />
          </Pressable>
        </ScrollView>
        </View>

        {/* Sub-toolbar: Highlight, Text Color, Background Color, Font Size & Font Family */}
        {toolbarPanel === 'style' && (
          <View style={[styles.subToolbar, { borderTopColor: tokens.divider }]}>
            <View style={styles.subRow}>
              <Highlighter size={14} color={tokens.textSecondary} />
              {HIGHLIGHT_COLORS.map((c, idx) => (
                <Pressable
                  key={idx}
                  onPress={() => applyFormatToActive({ highlightColor: c })}
                  style={[
                    styles.miniDot,
                    {
                      backgroundColor: c ?? tokens.surfaceInset,
                      borderColor: tokens.border,
                    },
                  ]}
                >
                  {!c && <X size={10} color={tokens.textMuted} />}
                </Pressable>
              ))}
              <View style={{ width: 8 }} />
              <Text style={{ fontSize: 11.5, color: tokens.textMuted, fontWeight: '700' }}>
                A
              </Text>
              {TEXT_COLORS.map((c, idx) => (
                <Pressable
                  key={idx}
                  onPress={() => applyFormatToActive({ textColor: c })}
                  style={[
                    styles.miniDot,
                    {
                      backgroundColor: c ?? tokens.surfaceInset,
                      borderColor: tokens.border,
                    },
                  ]}
                >
                  {!c && <X size={10} color={tokens.textMuted} />}
                </Pressable>
              ))}
            </View>
            <View style={styles.subRow}>
              {[13, 16, 19, 23].map((sz) => (
                <Pressable
                  key={sz}
                  onPress={() => applyFormatToActive({ fontSize: sz })}
                  style={[styles.miniChip, { backgroundColor: tokens.surfaceInset }]}
                >
                  <Text style={{ color: tokens.text, fontSize: 11.5, fontWeight: '600' }}>
                    {sz}px
                  </Text>
                </Pressable>
              ))}
              {(['system', 'serif', 'mono', 'rounded'] as FontFamilyKey[]).map((fk) => (
                <Pressable
                  key={fk}
                  onPress={() => applyFormatToActive({ fontFamily: fk })}
                  style={[styles.miniChip, { backgroundColor: tokens.surfaceInset }]}
                >
                  <Text
                    style={{
                      color: tokens.text,
                      fontSize: 11.5,
                      fontFamily: resolveFontFamily(fk),
                    }}
                  >
                    {fk}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {/* Sub-toolbar: Text Alignment, Indentation, Paragraph Spacing */}
        {toolbarPanel === 'block' && activeBlock && (
          <View style={[styles.subToolbar, { borderTopColor: tokens.divider }]}>
            <View style={styles.subRow}>
              {(['left', 'center', 'right', 'justify'] as TextAlign[]).map((al) => {
                const Icon =
                  al === 'center'
                    ? AlignCenter
                    : al === 'right'
                    ? AlignRight
                    : al === 'justify'
                    ? AlignJustify
                    : AlignLeft;
                return (
                  <Pressable
                    key={al}
                    onPress={() =>
                      updateBlock(activeBlock.id, (b) => ({ ...b, align: al }), true)
                    }
                    style={[
                      styles.miniChip,
                      {
                        backgroundColor:
                          (activeBlock.align ?? 'left') === al
                            ? tokens.accentSoft
                            : tokens.surfaceInset,
                      },
                    ]}
                  >
                    <Icon
                      size={15}
                      color={
                        (activeBlock.align ?? 'left') === al
                          ? accentColor
                          : tokens.text
                      }
                    />
                  </Pressable>
                );
              })}

              <Pressable
                onPress={() =>
                  updateBlock(
                    activeBlock.id,
                    (b) => ({ ...b, indent: Math.max(0, (b.indent ?? 0) - 1) }),
                    true,
                  )
                }
                style={[styles.miniChip, { backgroundColor: tokens.surfaceInset }]}
              >
                <Outdent size={15} color={tokens.text} />
              </Pressable>
              <Pressable
                onPress={() =>
                  updateBlock(
                    activeBlock.id,
                    (b) => ({ ...b, indent: Math.min(4, (b.indent ?? 0) + 1) }),
                    true,
                  )
                }
                style={[styles.miniChip, { backgroundColor: tokens.surfaceInset }]}
              >
                <Indent size={15} color={tokens.text} />
              </Pressable>

              {[4, 12, 22].map((sp) => (
                <Pressable
                  key={sp}
                  onPress={() =>
                    updateBlock(
                      activeBlock.id,
                      (b) => ({ ...b, paragraphSpacing: sp }),
                      true,
                    )
                  }
                  style={[styles.miniChip, { backgroundColor: tokens.surfaceInset }]}
                >
                  <Text style={{ color: tokens.text, fontSize: 11, fontWeight: '600' }}>
                    Gap {sp}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}
        </MorphSurface>
      )}

      {/* Blocks Canvas */}
      <View style={styles.blocksArea}>
        {blocks.map((block) => {
          if (block.type === 'divider') {
            return (
              <Pressable
                key={block.id}
                onLongPress={() => {
                  if (!readOnly && blocks.length > 1) {
                    onChangeBlocks(
                      blocks.filter((b) => b.id !== block.id),
                      true,
                    );
                  }
                }}
                style={styles.dividerWrap}
              >
                <View style={[styles.dividerLine, { backgroundColor: tokens.border }]} />
              </Pressable>
            );
          }

          const isHeading =
            block.type === 'h1' || block.type === 'h2' || block.type === 'h3';
          const blockFontSize =
            block.type === 'h1'
              ? baseFontSize + 9
              : block.type === 'h2'
              ? baseFontSize + 5
              : block.type === 'h3'
              ? baseFontSize + 2
              : block.type === 'code'
              ? Math.max(13, baseFontSize - 2)
              : baseFontSize;

          const textStyle: TextStyle = {
            color:
              block.type === 'code'
                ? '#ECEEF8'
                : block.type === 'checklist' && block.checked
                ? `${baseTextColor}70`
                : baseTextColor,
            fontFamily:
              block.type === 'code'
                ? resolveFontFamily('mono')
                : baseFont,
            fontSize: blockFontSize,
            fontWeight: isHeading ? '700' : '400',
            fontStyle: block.type === 'quote' ? 'italic' : 'normal',
            lineHeight: Math.round(blockFontSize * 1.48),
            textAlign: block.align ?? 'left',
            flex: 1,
            paddingVertical: 4,
          };

          const links = block.spans.filter((s) => s.style?.linkUrl);
          const hasInlineFormatting =
            block.spans.length > 1 || Boolean(block.spans[0]?.style);
          const plain = blockPlainText(block);

          return (
            <View
              key={block.id}
              style={[
                styles.blockRow,
                {
                  marginLeft: (block.indent ?? 0) * 18,
                  marginBottom: block.paragraphSpacing ?? 8,
                },
                block.type === 'quote'
                  ? {
                      borderLeftWidth: 3,
                      borderLeftColor: accentColor,
                      paddingLeft: 12,
                    }
                  : null,
                block.type === 'callout'
                  ? {
                      backgroundColor: `${accentColor}16`,
                      borderRadius: 12,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                    }
                  : null,
                block.type === 'code'
                  ? {
                      backgroundColor: '#181A24',
                      borderRadius: 10,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                    }
                  : null,
              ]}
            >
              {block.type === 'checklist' && (
                <Pressable
                  disabled={readOnly}
                  onPress={() => {
                    if (readOnly) return;
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                    updateBlock(
                      block.id,
                      (b) => ({ ...b, checked: !b.checked }),
                      true,
                    );
                  }}
                  style={[
                    styles.chkBox,
                    {
                      borderColor: block.checked ? accentColor : `${baseTextColor}55`,
                      backgroundColor: block.checked ? accentColor : 'transparent',
                    },
                  ]}
                >
                  {block.checked && <Check size={12} color="#FFFFFF" />}
                </Pressable>
              )}

              {block.type === 'bullet' && (
                <Text style={[styles.prefixGlyph, { color: accentColor }]}>•</Text>
              )}

              {block.type === 'numbered' && (
                <Text style={[styles.prefixGlyph, { color: accentColor, fontSize: 14 }]}>
                  {numberedMap.get(block.id) ?? 1}.
                </Text>
              )}

              <View style={{ flex: 1 }}>
                {readOnly ? (
                  <Text
                    selectable
                    style={[
                      textStyle,
                      plain === '' ? { color: `${baseTextColor}55` } : null,
                    ]}
                  >
                    {hasInlineFormatting
                      ? renderFormattedChildren(block, textStyle)
                      : plain ||
                        (blocks.length === 1
                          ? 'No note body yet. Tap Edit to write.'
                          : ' ')}
                  </Text>
                ) : (
                  <TextInput
                    ref={(r) => {
                      inputRefs.current[block.id] = r;
                    }}
                    multiline
                    scrollEnabled={false}
                    value={hasInlineFormatting ? undefined : plain}
                    onChangeText={(txt) => handleTextChange(block, txt)}
                    onFocus={() => {
                      setFocusedBlockId(block.id);
                      const end = plain.length;
                      setSelection({ start: end, end });
                      onCursorChange?.({ blockId: block.id, start: end, end });
                    }}
                    onSelectionChange={(e) => {
                      const sel = e.nativeEvent.selection;
                      if (focusedBlockId === block.id) {
                        setSelection(sel);
                      }
                      onCursorChange?.({ blockId: block.id, start: sel.start, end: sel.end });
                    }}
                    onKeyPress={(e) => handleKeyPress(block, e.nativeEvent.key)}
                    placeholder={
                      blocks.length === 1 && plain === ''
                        ? 'Start writing freely…'
                        : block.type === 'h1'
                        ? 'Heading 1'
                        : block.type === 'h2'
                        ? 'Heading 2'
                        : block.type === 'checklist'
                        ? 'Checklist item'
                        : ''
                    }
                    placeholderTextColor={`${baseTextColor}55`}
                    style={textStyle}
                  >
                    {hasInlineFormatting ? renderFormattedChildren(block, textStyle) : null}
                  </TextInput>
                )}

                {links.length > 0 && (
                  <View style={styles.inlineLinksRow}>
                    {links.map((lk, idx) => (
                      <Pressable
                        key={idx}
                        onPress={() =>
                          lk.style?.linkUrl &&
                          Linking.openURL(lk.style.linkUrl).catch(() => {})
                        }
                        style={[styles.inlineLinkChip, { backgroundColor: `${accentColor}1A` }]}
                      >
                        <Link2 size={11} color={accentColor} />
                        <Text
                          style={{ color: accentColor, fontSize: 11.5, fontWeight: '600' }}
                          numberOfLines={1}
                        >
                          {lk.text.trim()}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>
            </View>
          );
        })}

        {/* Easy tap area below last block in Edit mode to continue writing */}
        {!readOnly && (
          <Pressable
            onPress={() => {
              const last = blocks[blocks.length - 1];
              if (last && blockPlainText(last) === '' && last.type === 'paragraph') {
                inputRefs.current[last.id]?.focus();
              } else {
                const nb = createBlock('paragraph', '');
                onChangeBlocks([...blocks, nb], false);
                setTimeout(() => {
                  setFocusedBlockId(nb.id);
                  inputRefs.current[nb.id]?.focus();
                }, 30);
              }
            }}
            style={styles.tailTap}
          />
        )}
      </View>

      {/* Insert Hyperlink Modal */}
      <Modal
        visible={linkModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setLinkModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <MorphSurface variant="elevated" style={styles.linkCard}>
            <Text style={[styles.linkTitle, { color: tokens.text }]}>
              Insert Hyperlink
            </Text>
            <TextInput
              value={linkLabel}
              onChangeText={setLinkLabel}
              placeholder="Display text (optional)"
              placeholderTextColor={tokens.textMuted}
              style={[
                styles.linkInput,
                { backgroundColor: tokens.surfaceInset, color: tokens.text },
              ]}
            />
            <TextInput
              value={linkUrl}
              onChangeText={setLinkUrl}
              placeholder="https://example.com"
              placeholderTextColor={tokens.textMuted}
              autoCapitalize="none"
              keyboardType="url"
              style={[
                styles.linkInput,
                { backgroundColor: tokens.surfaceInset, color: tokens.text },
              ]}
            />
            <View style={styles.linkActions}>
              <Pressable
                onPress={() => setLinkModalOpen(false)}
                style={[styles.linkBtn, { backgroundColor: tokens.surfaceInset }]}
              >
                <Text style={{ color: tokens.textSecondary, fontWeight: '600' }}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={insertHyperlink}
                style={[styles.linkBtn, { backgroundColor: tokens.accent }]}
              >
                <Text style={{ color: tokens.accentOnAccent, fontWeight: '700' }}>Insert</Text>
              </Pressable>
            </View>
          </MorphSurface>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  toolbarWrap: {
    marginBottom: 12,
  },
  toolbarMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 8,
  },
  voicePinBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  toolbarScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 2,
  },
  tbBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tbSep: {
    width: 1,
    height: 18,
    marginHorizontal: 4,
  },
  subToolbar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  subRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  miniDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  blocksArea: {
    minHeight: 260,
  },
  blockRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  chkBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.6,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 7,
    marginRight: 10,
  },
  prefixGlyph: {
    fontSize: 18,
    fontWeight: '700',
    marginTop: 4,
    marginRight: 9,
    minWidth: 16,
  },
  dividerWrap: {
    paddingVertical: 14,
  },
  dividerLine: {
    height: 1,
    width: '100%',
  },
  inlineLinksRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  inlineLinkChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
  },
  tailTap: {
    height: 120,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  linkCard: {
    width: '100%',
    maxWidth: 360,
  },
  linkTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 12,
  },
  linkInput: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    fontSize: 14,
    marginBottom: 10,
  },
  linkActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 6,
  },
  linkBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 10,
  },
});
