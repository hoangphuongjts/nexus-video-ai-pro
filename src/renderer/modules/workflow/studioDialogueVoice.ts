import type { CharacterRef, SceneDialogueLine, SceneItem, ScriptConfig } from '../../core/AppContext';
import type { VoicePreset } from '../../components/VoiceLibraryModal';
import { DEFAULT_VOICE_ID, isKnownBrokenVoiceId, isOfflinePresetName, resolvePresetForVoiceName } from '../../../shared/voiceNameMap';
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
  text: string,
  options?: { throwOnKokoroMismatch?: boolean }
) {
  if (speaker?.voiceBinding) {
    const { provider, voiceId } = speaker.voiceBinding;
    if (!voiceId.trim() || isKnownBrokenVoiceId(voiceId)) {
      throw new Error(`Giọng đã khóa của ${speaker.name} không hợp lệ. Hãy chọn lại trong Thư viện giọng.`);
    }
    const language = resolveDialogueVoice({ language: script.language, provider, sampleText: text }).languageCode;
    const kokoroLanguage = kokoroVoiceLanguage(voiceId);
    if (kokoroLanguage && kokoroLanguage !== language) {
      const mismatchMsg = `Giọng đã khóa của ${speaker.name} chỉ đọc ${languageLabelOf(kokoroLanguage)}. Hãy đổi giọng hoặc đổi ngôn ngữ thoại.`;
      if (options?.throwOnKokoroMismatch !== false) {
        throw new Error(mismatchMsg);
      }
      if (language === 'vi') {
        const fallbackVoice = (script.voiceId && isOfflinePresetName(script.voiceId) ? script.voiceId : '') || DEFAULT_VOICE_ID;
        return {
          provider: 'cit' as const,
          voiceId: fallbackVoice,
          languageCode: 'vi',
          label: speaker.name,
          note: null,
          warning: `${mismatchMsg} Đã tạm dùng giọng Việt ${fallbackVoice} để thoại ra tiếng Việt.`,
          fallbackVoiceId: null,
          endpoint: ttsCfg.citEndpoint
        };
      }
      return {
        provider,
        voiceId,
        languageCode: kokoroLanguage,
        label: speaker.name,
        note: null,
        warning: mismatchMsg,
        fallbackVoiceId: DEFAULT_VOICE_ID,
        endpoint: provider === 'cit' ? ttsCfg.citEndpoint : undefined
      };
    }
    let bindingWarning: string | null = null;
    if (!kokoroLanguage && language !== 'vi' && (provider === 'vieneu' || provider === 'cit')) {
      bindingWarning = `Giọng đã khóa "${speaker.voiceBinding.name || voiceId}" của ${speaker.name} là giọng tiếng Việt, nhưng ngôn ngữ thoại đang là ${languageLabelOf(language)} — giọng này có thể đọc sai phát âm ngoại ngữ.`;
    }
    return {
      provider, voiceId, languageCode: language,
      label: speaker.name, note: null, warning: bindingWarning, fallbackVoiceId: null,
      endpoint: provider === 'cit' ? ttsCfg.citEndpoint : provider === 'vieneu' ? ttsCfg.vieneuEndpoint : undefined
    };
  }

  const defaultProvider = script.ttsProvider;
  const isOfflineProvider = defaultProvider === 'vieneu' || defaultProvider === 'cit';
  const savedVoice = script.voiceId?.trim();
  const globalVoice = ttsCfg[defaultProvider + 'Voice'];
  const droppedOfflinePreset = !isOfflineProvider && Boolean(savedVoice) && isOfflinePresetName(savedVoice);
  const usableSaved = savedVoice && savedVoice !== script.voiceName && !isKnownBrokenVoiceId(savedVoice)
    && (isOfflineProvider || !isOfflinePresetName(savedVoice))
    ? savedVoice
    : '';
  const usableGlobal = globalVoice && !isKnownBrokenVoiceId(globalVoice)
    && (isOfflineProvider || !isOfflinePresetName(globalVoice))
    ? globalVoice
    : '';
  const defaultVoice = usableSaved
    || resolvePresetForVoiceName(script.voiceName, defaultProvider)
    || usableGlobal
    || '';
  let provider = defaultProvider;
  let voiceId = defaultVoice;
  let voiceName = script.voiceName;
  let warning: string | null = droppedOfflinePreset
    ? `Giọng "${savedVoice}" chỉ dùng cho VieNeu/CIT — đã bỏ qua khi chuyển sang Engine ${defaultProvider}.`
    : null;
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
      warning = [warning, `Giọng "${legacyVoice}" của ${speaker?.name} chưa xác định được. Dùng giọng dự án.`].filter(Boolean).join(' ');
    }
  }
  const result = resolveDialogueVoice({
    language: script.language, voiceName, voiceId, provider, sampleText: text, defaultVoiceId: DEFAULT_VOICE_ID
  });
  const needsProviderDefault = (result.provider === 'windows' || result.provider === 'elevenlabs') && !voiceId;
  return {
    ...result,
    voiceId: needsProviderDefault ? '' : result.voiceId,
    warning: [warning, result.warning].filter(Boolean).join(' ') || null,
    label: speaker?.name || script.voiceName || 'Mặc định',
    endpoint: result.provider === 'cit' ? ttsCfg.citEndpoint : result.provider === 'vieneu' ? ttsCfg.vieneuEndpoint : undefined
  };
}

export function resolveStudioDialogueSafe(
  script: ScriptConfig,
  ttsCfg: Record<string, string>,
  voices: VoicePreset[],
  speaker: CharacterRef | undefined,
  text: string
) {
  return resolveStudioDialogue(script, ttsCfg, voices, speaker, text, { throwOnKokoroMismatch: false });
}

