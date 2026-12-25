function doPost(event) {
  try {
    const payload = JSON.parse(event.postData.contents);
    const caller = verifyFirebaseUser(payload.idToken);

    if (payload.type === 'message') {
      return jsonResponse(handleMessageNotification(caller, payload));
    }
    if (payload.type === 'call') {
      return jsonResponse(handleCallNotification(caller, payload));
    }
    throw new Error('Unsupported notification type.');
  } catch (error) {
    console.error('Email notification request failed:', error.message);
    return jsonResponse({ ok: false });
  }
}

function verifyFirebaseUser(idToken) {
  if (typeof idToken !== 'string' || idToken.length < 100 || idToken.length > 10000) {
    throw new Error('Invalid Firebase ID token.');
  }
  const apiKey = requiredProperty('FIREBASE_WEB_API_KEY');
  const response = UrlFetchApp.fetch(
    'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(apiKey),
    {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ idToken: idToken }),
      muteHttpExceptions: true,
    },
  );
  if (response.getResponseCode() !== 200) {
    throw new Error('Firebase token verification failed.');
  }
  const users = JSON.parse(response.getContentText()).users || [];
  if (!users[0] || typeof users[0].localId !== 'string') {
    throw new Error('Firebase token has no user.');
  }
  return users[0].localId;
}

function handleMessageNotification(callerUid, payload) {
  requireId(payload.chatId, 'chat ID');
  requireId(payload.messageId, 'message ID');

  const message = getFirestoreDocument(['chats', payload.chatId, 'messages', payload.messageId]);
  if (!message || readField(message, 'senderId') !== callerUid ||
      readField(message, 'chatId') !== payload.chatId) {
    throw new Error('Message does not belong to the signed-in sender.');
  }

  const chat = getFirestoreDocument(['chats', payload.chatId]);
  const participants = readField(chat, 'participantIds') || [];
  if (participants.length !== 2 || participants.indexOf(callerUid) === -1) {
    throw new Error('Chat participants are invalid.');
  }
  const recipientUid = participants.filter(function (uid) {
    return uid !== callerUid;
  })[0];
  const unreadCounts = readField(chat, 'unreadCounts') || {};
  if (!recipientUid || Number(unreadCounts[recipientUid] || 0) < 1) {
    return { ok: true, skipped: 'no_unread_message' };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (!notificationsEnabled(recipientUid)) {
      return { ok: true, skipped: 'notifications_disabled' };
    }

    const properties = PropertiesService.getScriptProperties();
    const lastMessageKey = 'last_message_' + hashKey(recipientUid + '_' + payload.chatId);
    const previousMessageId = properties.getProperty(lastMessageKey);
    if (previousMessageId) {
      const previousMessage = getFirestoreDocument([
        'chats',
        payload.chatId,
        'messages',
        previousMessageId,
      ]);
      const previousReadBy = previousMessage ? readField(previousMessage, 'readBy') || [] : [];
      if (previousMessageId === payload.messageId || previousReadBy.indexOf(recipientUid) === -1) {
        return { ok: true, skipped: 'conversation_already_notified' };
      }
    }

    const recipientEmail = getRecipientEmail(recipientUid);
    if (!recipientEmail) return { ok: true, skipped: 'no_recipient_email' };
    const sender = readField(chat, 'participants') || {};
    const senderInfo = sender[callerUid] || {};
    const senderName = senderInfo.displayName || senderInfo.username || 'Someone';

    MailApp.sendEmail({
      to: recipientEmail,
      subject: senderName + ' sent you a message on JivanSathi',
      body: senderName + ' sent you a message. Sign in to JivanSathi to read and reply.',
      name: 'JivanSathi',
    });
    properties.setProperty(lastMessageKey, payload.messageId);
    return { ok: true, sent: true };
  } finally {
    lock.releaseLock();
  }
}

function handleCallNotification(callerUid, payload) {
  requireId(payload.callId, 'call ID');
  const call = getFirestoreDocument(['calls', payload.callId]);
  if (!call || readField(call, 'callerId') !== callerUid ||
      readField(call, 'status') !== 'ringing') {
    throw new Error('Call is not a ringing call from the signed-in user.');
  }

  const recipientUid = readField(call, 'calleeId');
  requireId(recipientUid, 'recipient ID');
  const cache = CacheService.getScriptCache();
  const dedupeKey = 'call_' + hashKey(payload.callId);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (cache.get(dedupeKey)) return { ok: true, skipped: 'already_notified' };
    if (!notificationsEnabled(recipientUid)) {
      return { ok: true, skipped: 'notifications_disabled' };
    }

    const recipientEmail = getRecipientEmail(recipientUid);
    if (!recipientEmail) return { ok: true, skipped: 'no_recipient_email' };
    const callType = readField(call, 'type') === 'video' ? 'video' : 'audio';
    const callerName = readField(call, 'callerDisplayName') || 'Someone';

    MailApp.sendEmail({
      to: recipientEmail,
      subject: 'Incoming ' + callType + ' call on JivanSathi',
      body: callerName + ' is calling you on JivanSathi. Open the app to answer if the call is still active.',
      name: 'JivanSathi',
    });
    cache.put(dedupeKey, 'sent', 21600);
    return { ok: true, sent: true };
  } finally {
    lock.releaseLock();
  }
}

function notificationsEnabled(uid) {
  const settings = getFirestoreDocument(['users', uid, 'private', 'notification-settings']);
  return !settings || readField(settings, 'enabled') !== false;
}

function getRecipientEmail(uid) {
  const account = getFirestoreDocument(['users', uid, 'private', 'account']);
  const email = account ? readField(account, 'email') : '';
  return typeof email === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : '';
}

function getFirestoreDocument(pathSegments) {
  const projectId = requiredProperty('FIREBASE_PROJECT_ID');
  const databaseId = requiredProperty('FIREBASE_DATABASE_ID');
  const path = pathSegments.map(function (segment) {
    return encodeURIComponent(segment);
  }).join('/');
  const url = 'https://firestore.googleapis.com/v1/projects/' +
    encodeURIComponent(projectId) + '/databases/' + encodeURIComponent(databaseId) +
    '/documents/' + path;
  const response = UrlFetchApp.fetch(url, {
    method: 'get',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() === 404) return null;
  if (response.getResponseCode() !== 200) {
    throw new Error('Firestore lookup failed with status ' + response.getResponseCode() + '.');
  }
  return JSON.parse(response.getContentText());
}

function readField(document, fieldName) {
  if (!document || !document.fields || !document.fields[fieldName]) return undefined;
  return decodeFirestoreValue(document.fields[fieldName]);
}

function decodeFirestoreValue(value) {
  if (Object.prototype.hasOwnProperty.call(value, 'stringValue')) return value.stringValue;
  if (Object.prototype.hasOwnProperty.call(value, 'booleanValue')) return value.booleanValue;
  if (Object.prototype.hasOwnProperty.call(value, 'integerValue')) return Number(value.integerValue);
  if (Object.prototype.hasOwnProperty.call(value, 'doubleValue')) return value.doubleValue;
  if (value.arrayValue) {
    return (value.arrayValue.values || []).map(decodeFirestoreValue);
  }
  if (value.mapValue) {
    const fields = value.mapValue.fields || {};
    return Object.keys(fields).reduce(function (result, key) {
      result[key] = decodeFirestoreValue(fields[key]);
      return result;
    }, {});
  }
  return undefined;
}

function requireId(value, label) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,260}$/.test(value)) {
    throw new Error('Invalid ' + label + '.');
  }
}

function requiredProperty(key) {
  const value = PropertiesService.getScriptProperties().getProperty(key);
  if (!value) throw new Error('Missing Apps Script property: ' + key);
  return value;
}

function hashKey(value) {
  return Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value),
  ).replace(/=+$/, '');
}

function jsonResponse(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
