import { useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Image, type ImageSource } from 'expo-image';
import type { WhatsappTemplateDto } from '@vastu/contracts';
import { Text } from '@/components/ui/text';
import { colors, font, radius, space, whatsappPreview } from '@/constants/theme';
import { useTemplateHeaderImage } from '@/features/proposals/use-proposals';
import { previewParts, renderTemplatePreview, type PreviewPart } from '@/lib/whatsapp-template';

function HighlightedText({ parts, baseStyle }: { parts: PreviewPart[]; baseStyle?: object }) {
  return (
    <Text style={baseStyle}>
      {parts.map((p, i) =>
        p.filled ? (
          <Text key={i} style={baseStyle}>
            {p.text}
          </Text>
        ) : (
          <Text key={i} style={[baseStyle, styles.unfilledSlot]}>
            {p.text}
          </Text>
        ),
      )}
    </Text>
  );
}

/** The stored picture, or WhatsApp's sample, or a quiet placeholder. `override` is the staff's own cover. */
function HeaderMedia({
  template,
  override,
}: {
  template: WhatsappTemplateDto;
  override?: string | null;
}) {
  const media = template.headerMedia!;
  const stored = useTemplateHeaderImage(template);
  const [storedFailedFor, setStoredFailedFor] = useState<string | null>(null);
  const [sampleFailedFor, setSampleFailedFor] = useState<string | null>(null);
  const storedFailed = storedFailedFor === template.id;
  const sampleFailed = sampleFailedFor === template.id;

  if (media.format === 'DOCUMENT') {
    return (
      <View style={styles.docBox}>
        <Feather name="file-text" size={18} color={colors.mutedForeground} />
        <Text variant="caption" color={colors.inkDeep} style={{ flex: 1 }}>
          Document (the quotation PDF is attached here)
        </Text>
      </View>
    );
  }
  if (media.format === 'VIDEO') {
    return (
      <View style={styles.videoBox}>
        <Feather name="video" size={24} color={colors.mutedForeground} />
      </View>
    );
  }

  let source: ImageSource | null = null;
  let usingStored = false;
  let usingSample = false;
  if (override) {
    source = { uri: override };
  } else if (stored.data && !storedFailed) {
    source = stored.data;
    usingStored = true;
  } else if (media.sampleUrl && !sampleFailed) {
    source = { uri: media.sampleUrl };
    usingSample = true;
  }

  if (!source) {
    return (
      <View style={styles.imagePlaceholder}>
        <Feather name="image" size={20} color={colors.mutedForeground} />
      </View>
    );
  }

  return (
    <Image
      source={source}
      contentFit="cover"
      style={styles.headerImage}
      onError={() => {
        if (usingStored) setStoredFailedFor(template.id);
        else if (usingSample) setSampleFailedFor(template.id);
      }}
    />
  );
}

const buttonIcon = (type: string): 'external-link' | 'phone' | 'corner-up-left' =>
  type === 'URL' ? 'external-link' : type === 'PHONE_NUMBER' ? 'phone' : 'corner-up-left';

/**
 * A WhatsApp-style bubble of an approved template, filled with the values typed so far. What staff
 * see here is what the customer gets: header picture, wording, footer and buttons all come from the
 * template itself. Unfilled `{{n}}` slots are highlighted.
 */
export function TemplatePreview({
  template,
  values,
  headerImageUrl,
  time = '11:30 AM',
  style,
}: {
  template: WhatsappTemplateDto;
  /** Slot id -> value, e.g. `{ 'body.1': 'Anita' }`. */
  values: Record<string, string>;
  /** The picture that replaces the template's own header image (e.g. the first photo). */
  headerImageUrl?: string | null;
  time?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.wallpaper, style]}>
      <View style={styles.bubble}>
        {template.headerMedia ? <HeaderMedia template={template} override={headerImageUrl} /> : null}
        {template.headerText ? (
          <View style={styles.textPad}>
            <HighlightedText parts={previewParts(template.headerText, values, 'header')} baseStyle={styles.headerText} />
          </View>
        ) : null}
        <View style={styles.textPad}>
          {template.bodyText ? (
            <HighlightedText parts={previewParts(template.bodyText, values)} baseStyle={styles.bodyText} />
          ) : (
            <Text style={styles.bodyText}>{renderTemplatePreview(template, values)}</Text>
          )}
        </View>
        {template.footerText ? (
          <Text style={[styles.textPad, styles.footerText]}>{template.footerText}</Text>
        ) : null}
        <View style={[styles.textPad, styles.timeRow]}>
          <Text style={styles.timeText}>{time}</Text>
          <View style={styles.checks}>
            <Feather name="check" size={12} color={whatsappPreview.check} />
            <Feather name="check" size={12} color={whatsappPreview.check} style={styles.secondCheck} />
          </View>
        </View>
      </View>

      {template.buttons.length > 0 ? (
        <View style={styles.buttons}>
          {template.buttons.map((b) => (
            <View key={b.index} style={styles.buttonRow}>
              <Feather name={buttonIcon(b.type)} size={13} color={whatsappPreview.link} />
              <Text style={styles.buttonText}>{b.text}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wallpaper: {
    borderRadius: radius.xl,
    backgroundColor: whatsappPreview.wallpaper,
    padding: space[3],
  },
  bubble: {
    gap: 6,
    borderRadius: radius.lg,
    borderTopLeftRadius: 2,
    backgroundColor: whatsappPreview.bubble,
    padding: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  docBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    borderRadius: radius.md,
    backgroundColor: whatsappPreview.mediaPlaceholder,
    padding: space[3],
  },
  videoBox: {
    aspectRatio: 16 / 9,
    borderRadius: radius.md,
    backgroundColor: whatsappPreview.mediaPlaceholder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imagePlaceholder: {
    aspectRatio: 1.91,
    borderRadius: radius.md,
    backgroundColor: whatsappPreview.mediaPlaceholder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerImage: {
    width: '100%',
    aspectRatio: 1.91,
    borderRadius: radius.md,
  },
  textPad: {
    paddingHorizontal: space[1],
  },
  headerText: {
    fontFamily: font.semibold,
    fontSize: 13,
    lineHeight: 18,
    color: colors.foreground,
  },
  bodyText: {
    fontFamily: font.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.foreground,
  },
  unfilledSlot: {
    backgroundColor: whatsappPreview.highlightBg,
    color: whatsappPreview.highlightFg,
    fontFamily: font.medium,
  },
  footerText: {
    fontFamily: font.regular,
    fontSize: 12,
    lineHeight: 16,
    color: colors.mutedForeground,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 3,
  },
  timeText: {
    fontFamily: font.regular,
    fontSize: 11,
    lineHeight: 14,
    color: colors.mutedForeground,
  },
  checks: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  secondCheck: {
    marginLeft: -7,
  },
  buttons: {
    marginTop: space[1],
    gap: space[1],
  },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.lg,
    backgroundColor: whatsappPreview.bubble,
    paddingVertical: space[2],
    paddingHorizontal: space[3],
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  buttonText: {
    fontFamily: font.medium,
    fontSize: 13,
    lineHeight: 18,
    color: whatsappPreview.link,
  },
});
