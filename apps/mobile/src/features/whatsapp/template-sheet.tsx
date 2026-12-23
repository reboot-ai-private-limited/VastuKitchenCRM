import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { WhatsappTemplateDto } from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { TemplatePreview } from '@/components/whatsapp/template-preview';
import { colors, radius, space } from '@/constants/theme';
import { useWhatsappTemplates } from '@/features/proposals/use-proposals';
import { newRequestId } from './whatsapp-helpers';
import { useSendWhatsappTemplate } from './use-whatsapp';
import { fillableSlots, slotLabel, templatePayload } from '@/lib/whatsapp-template';

/**
 * A template the phone can send as it is. One with a picture or file that is not stored, or a link
 * the server fills from a proposal, is sent from the web or from the proposal.
 */
const sendableHere = (t: WhatsappTemplateDto) =>
  (!t.headerMedia || t.headerMedia.hasStoredFile) &&
  t.variables.every((v) => !v.id.startsWith('button.'));

/** Pick an approved template, fill its blanks and send it into this chat. */
export function TemplateSheet({
  conversationId,
  firstName,
  visible,
  onClose,
}: {
  conversationId: string;
  firstName: string;
  visible: boolean;
  onClose: () => void;
}) {
  const templatesQ = useWhatsappTemplates(visible);
  const send = useSendWhatsappTemplate(conversationId);
  const [templateId, setTemplateId] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [requestId, setRequestId] = useState(newRequestId);
  const [error, setError] = useState<string | null>(null);

  const all = templatesQ.data ?? [];
  const list = all.filter(sendableHere);
  const template = list.find((t) => t.id === templateId) ?? null;
  const slots = template ? fillableSlots(template) : [];
  const valueOf = (id: string) => values[id] ?? (id === 'body.1' ? firstName : '');
  const ready = !!template && slots.every((v) => valueOf(v.id).trim());

  const pick = (id: string) => {
    setTemplateId(id);
    setValues({});
    setError(null);
    setRequestId(newRequestId());
  };

  const submit = () => {
    if (!template || !ready || send.isPending) return;
    setError(null);
    const { variables } = templatePayload(template, values, firstName, '');
    send.mutate(
      { templateId: template.id, variables, clientRequestId: requestId },
      {
        onSuccess: (res) => {
          if (res.outcome === 'failed') {
            setError(res.errorMessage ?? 'WhatsApp did not accept the message.');
            setRequestId(newRequestId());
            return;
          }
          pick('');
          onClose();
        },
        onError: (e) => setError(e.message),
      },
    );
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Send template"
      footer={
        <Button title="Send" onPress={submit} disabled={!ready} loading={send.isPending} fullWidth />
      }
    >
      {templatesQ.isPending ? <Text muted>Loading templates…</Text> : null}
      {templatesQ.error ? <Text muted>{templatesQ.error.message}</Text> : null}
      {templatesQ.data && list.length === 0 ? (
        <Text muted>No template can be sent from the phone.</Text>
      ) : null}
      {list.map((t) => (
        <PressableScale
          key={t.id}
          onPress={() => pick(t.id)}
          accessibilityRole="radio"
          accessibilityState={{ checked: t.id === templateId }}
          accessibilityLabel={t.name}
          style={[styles.row, t.id === templateId && styles.chosen]}
        >
          <Text variant="label">{t.name.replace(/[_-]+/g, ' ')}</Text>
          <Text variant="caption" muted numberOfLines={2}>
            {t.bodyText ?? t.language}
          </Text>
        </PressableScale>
      ))}
      {all.length > list.length ? (
        <Text variant="caption" muted>
          Templates that need a picture, file or proposal link are sent from the web or a proposal.
        </Text>
      ) : null}
      {template ? (
        <View style={{ gap: space[3] }}>
          {slots.map((v) => (
            <FormField
              key={v.id}
              label={v.id === 'body.1' ? 'Name in the message' : slotLabel(v.id, template.name)}
              value={valueOf(v.id)}
              onChangeText={(text) => setValues((cur) => ({ ...cur, [v.id]: text }))}
            />
          ))}
          <TemplatePreview template={template} values={{ 'body.1': firstName, ...values }} />
        </View>
      ) : null}
      {error ? (
        <Text variant="caption" color={colors.destructive}>
          {error}
        </Text>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  row: {
    padding: space[3],
    gap: 2,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
  },
  chosen: { borderColor: colors.primary, borderWidth: 2 },
});
