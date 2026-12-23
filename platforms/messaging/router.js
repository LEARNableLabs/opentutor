/**
 * Message router — inspects incoming updates and dispatches to the right handler.
 * Owner dev messages take priority over tutor input.
 */

import { handleCommand, isCommand } from './commands.js';
import { handleCallback } from './callbacks.js';
import { handleOnboarding, isOnboarding } from './onboarding.js';
import { handleChat } from './chat.js';
import { handleLessonAnswer } from './lesson.js';
import { isGroupChat, addGroupMember, appendMemory, findReviewCard, findSharedReviewCard } from './state.js';
import { recordCardAnswer } from './recall.js';
import { runWithReqId, log } from './logger.js';
import { replyingTo, markSeen } from './ack.js';
import { readVoice } from './voice.js';
import { getSharedReviewState, isScopedLessonChat, LegacyLessonStateError, sharedGroupChatAllowed, usesSharedGroup, usesSharedLessons } from './shared-lesson-state.js';
import { handleSharedGroupCommand } from './shared-group.js';

const UNSUPPORTED_MEDIA_TYPES = ['photo', 'document', 'audio', 'video', 'sticker', 'animation', 'video_note'];
const UNSUPPORTED_ATTACHMENT_MESSAGE = "Attachments aren't supported yet — I can't read photos, files, or other media. Please type your message or send a voice note instead.";

function isMediaAttachment(message) {
  return UNSUPPORTED_MEDIA_TYPES.some((type) => message?.[type] != null);
}

export async function route(update, channel, skills, devMode) {
  return runWithReqId(async () => {
    try {
      return await dispatch(update, channel, skills, devMode);
    } catch (err) {
      // A handler blew up mid-conversation. Tell the student something rather than
      // going silent, but never surface the error itself.
      const chatId = update.message?.chat?.id || update.callback_query?.message?.chat?.id;
      if (err instanceof LegacyLessonStateError) {
        log.error({ chat_id: chatId, file: err.file, error_class: err.errorClass }, 'legacy lesson state migration failed');
      } else if (usesSharedLessons(chatId) || usesSharedGroup(chatId)) log.error({ chat_id: chatId }, 'shared lesson routing failed');
      else log.error({ err, chat_id: chatId }, 'handler failed');
      if (chatId) {
        try {
          await channel.sendMessage(chatId, "Something went wrong on my end — nothing you did. Send that again, or type /next to pick up where we left off.");
        } catch (sendErr) {
          const details = usesSharedLessons(chatId) || usesSharedGroup(chatId) ? {} : { err: sendErr };
          log.error({ ...details, chat_id: chatId }, 'could not deliver the failure notice');
        }
      }
    }
  });
}

async function dispatch(update, channel, skills, devMode) {
  const message = update.message;
  const chat = (message || update.callback_query?.message)?.chat;
  if (usesSharedGroup(chat?.id)) {
    const sender = update.callback_query?.from || message?.from;
    if (!['group', 'supergroup'].includes(chat.type) || message?.sender_chat || !sharedGroupChatAllowed(chat.id, sender)) return;
    if (update.callback_query) return channel.answerCallback(update.callback_query.id);
    const name = [sender.first_name, sender.last_name].filter(Boolean).join(' ');
    const config = addGroupMember(chat.id, sender.id, name);
    const text = message?.text?.trim();
    // #295: Group input never enters a student's lesson or the installation's chat handler.
    if (text && isCommand(text)) return handleSharedGroupCommand(text, chat.id, config, channel, skills);
    return;
  }

  // #479: Authorized dev instructions must never enter tutor logs, sessions or calls.
  if (!update.callback_query && devMode && await devMode.handle(message, { scoped: isScopedLessonChat(chat?.id) })) return;

  // A voice message is logged as such: its transcript never is (#25).
  // #295: A private answer can come from a group lesson, so keep shared DM text out of logs.
  const input = usesSharedLessons(chat?.id) ? (message?.voice ? 'voice' : 'private update')
    : message?.text || update.callback_query?.data || (message?.voice ? 'voice' : 'unknown');
  const user_id = update.message?.from?.id || update.callback_query?.from?.id;
  log.info({ user_id, input: String(input).slice(0, 60) }, 'route');

  // Callback query (button tap)
  if (update.callback_query) {
    return handleCallback(update.callback_query, channel, skills);
  }

  // Poll answer
  if (update.poll_answer) {
    const answer = update.poll_answer;
    const optionIds = answer.option_ids || [];
    appendMemory(`Quiz poll answered: options [${optionIds.join(', ')}] by user ${answer.user?.id || 'unknown'}`);
    // A forwarded poll can collect strangers' votes (#294). Count only the intended student's answer.
    if (!optionIds.length) return;
    const state = await getSharedReviewState(answer.user?.id);
    const card = state ? await findSharedReviewCard(answer.poll_id, state) : findReviewCard(answer.poll_id);
    if (card && answer.user?.id === card.chatId) {
      const grade = Number.isInteger(card.correctIndex) ? Number(optionIds[0] === card.correctIndex) : null;
      await recordCardAnswer(card, grade, undefined, state);
    }
    return;
  }

  const chatId = message?.chat?.id;
  if (!chatId) return;
  const userId = message.from?.id;
  const sharedLessons = usesSharedLessons(chatId);
  if (sharedLessons && userId !== chatId) return;

  // Text or voice message
  if (!message.text && !message.voice) {
    const isPrivateChat = (!message.chat.type || message.chat.type === 'private') && !isGroupChat(chatId, userId);
    if (isPrivateChat && (isMediaAttachment(message) || message.caption?.trim())) {
      const replyChannel = replyingTo(channel, message);
      markSeen(replyChannel);
      await replyChannel.sendMessage(chatId, UNSUPPORTED_ATTACHMENT_MESSAGE);
    }
    return;
  }
  // #457: React to the message at once (a voice message too), and let the first reply quote it.
  // Voice notices and the transcript echo go out on the plain channel, so the answer is what quotes.
  const rawChannel = channel;
  channel = replyingTo(rawChannel, message);
  markSeen(channel);
  // A voice message becomes its transcript, then goes where typed text goes (#25).
  const text = message.text?.trim() ?? await readVoice(message.voice, chatId, rawChannel);
  if (!text) return;

  // Track group members
  if (isGroupChat(chatId, userId)) {
    const name = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(' ');
    addGroupMember(chatId, userId, name);
  }

  // Commands take priority. Only typed ones: a misheard word must not run one (#25).
  if (message.text && isCommand(text)) {
    return handleCommand(text, chatId, channel, skills);
  }

  // Onboarding flow (if active) — check before active lessons for non-scoped chats
  // so onboarding replies are not intercepted as answers to an earlier lesson.
  if (!isScopedLessonChat(chatId) && isOnboarding()) {
    return handleOnboarding(text, chatId, channel, skills);
  }

  // Active Socratic lesson — route free-text answers to shared lessonTurn handler (#295).
  if (sharedLessons) {
    if (await handleLessonAnswer(text, chatId, channel)) return;
    if (isScopedLessonChat(chatId)) return channel.sendMessage(chatId, 'Type /next followed by a topic slug to start a lesson.');
  }

  // General chat
  return handleChat(text, chatId, channel, skills);
}
