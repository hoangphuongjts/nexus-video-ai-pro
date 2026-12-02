import type { CharacterRef, SceneDialogueLine, SceneItem, ScriptConfig } from '../../core/AppContext';
import type { VoicePreset } from '../../components/VoiceLibraryModal';
import { DEFAULT_VOICE_ID, isKnownBrokenVoiceId, resolvePresetForVoiceName } from '../../../shared/voiceNameMap';
import { kokoroVoiceLanguage, languageLabelOf, resolveDialogueVoice } from '../../../shared/kokoroVoices';

export function getStudioSceneDialogue(scene: Pick<SceneItem, 'dialogue' | 'dialogueLines'>): SceneDialogueLine[] {
  const lines = (scene.dialogueLines || []).filter((line) => line.text.trim());
  return lines.length ? lines : scene.dialogue?.trim() ? [{ id: '', text: scene.dialogue }] : [];
}

export function resolveStudioDialogue(
  script: ScriptConfig,
  ttsCfg: Record<string, string>,
  voices: VoicePreset[],
  speaker: CharacterRef | undefined,
  text: string
) {
  if (speaker?.voiceBinding) {
    const { provider, voiceId } = speaker.voiceBinding;
    if (!voiceId.trim() || isKnownBrokenVoiceId(voiceId)) {
      throw new Error(`Giọng đã khóa của ${speaker.name} không hợp lệ. Hãy chọn lại trong Thư viện giọng.`);
    }
    const language = resolveDialogueVoice({ language: script.language, provider, sampleText: text }).languageCode;
    const kokoroLanguage = kokoroVoiceLanguage(voiceId);
    if (kokoroLanguage && kokoroLanguage !== language) {
      throw new Error(`Giọng đã khóa của ${speaker.name} chỉ đọc ${languageLabelOf(kokoroLanguage)}. Hãy đổi giọng hoặc đổi ngôn ngữ thoại.`);
    }
    return {
      provider, voiceId, languageCode: language,
      label: speaker.name, note: null, warning: null, fallbackVoiceId: null,
      endpoint: provider === 'cit' ? ttsCfg.citEndpoint : provider === 'vieneu' ? ttsCfg.vieneuEndpoint : undefined
    };
  }

  const defaultProvider = script.ttsProvider;
  const savedVoice = script.voiceId?.trim();
  const globalVoice = ttsCfg[defaultProvider + 'Voice'];
  const defaultVoice = savedVoice && savedVoice !== script.voiceName && !isKnownBrokenVoiceId(savedVoice) ? savedVoice
    : resolvePresetForVoiceName(script.voiceName, defaultProvider)
      || (globalVoice && !isKnownBrokenVoiceId(globalVoice) ? globalVoice : '');
  let provider = defaultProvider;
  let voiceId = defaultVoice;
  let voiceName = script.voiceName;
  let warning: string | null = null;
  const legacyVoice = speaker?.voice?.trim();
  if (legacyVoice) {
    const matches = voices.filter((preset) => preset.voiceId === legacyVoice || preset.name === legacyVoice);
    const exact = matches.find((preset) => preset.provider === defaultProvider) || (matches.length === 1 ? matches[0] : undefined);
    const mapped = resolvePresetForVoiceName(legacyVoice, defaultProvider);
    if (exact && !isKnownBrokenVoiceId(exact.voiceId)) {
      provider = exact.provider;
      voiceId = exact.voiceId;
      voiceName = exact.name;
    } else if (mapped) {
      voiceId = mapped;
      voiceName = legacyVoice;
    } else {
      warning = `Giọng "${legacyVoice}" của ${speaker?.name} chưa xác định được. Dùng giọng dự án.`;
    }
  }
  const result = resolveDialogueVoice({
    language: script.language, voiceName, voiceId, provider, sampleText: text, defaultVoiceId: DEFAULT_VOICE_ID
  });
  return {
    ...result,
    voiceId: result.provider === 'windows' && !voiceId ? '' : result.voiceId,
    warning: [warning, result.warning].filter(Boolean).join(' ') || null,
    label: speaker?.name || script.voiceName || 'Mặc định',
    endpoint: result.provider === 'cit' ? ttsCfg.citEndpoint : result.provider === 'vieneu' ? ttsCfg.vieneuEndpoint : undefined
  };
}

