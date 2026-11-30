const FINDU_CONFIG = {
  spreadsheetName: 'FindU_DB',
  sheetName: 'LostFound',
  headers: [
    'id',
    'type',
    'itemName',
    'category',
    'location',
    'date',
    'description',
    'storageLocation',
    'status',
    'createdAt'
  ],
  categories: [
    '지갑',
    '전자기기',
    '학생증·신분증',
    '가방',
    '의류',
    '액세서리',
    '도서·문구',
    '기타'
  ],
  statuses: ['searching', 'stored', 'returned'],
  adminTokenSeconds: 1800
};

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('FindU | 잃어버린 물건과 주인을 연결하다')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function setup() {
  const properties = PropertiesService.getScriptProperties();
  let spreadsheetId = properties.getProperty('SPREADSHEET_ID');
  let spreadsheet;

  if (spreadsheetId) {
    spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  } else {
    spreadsheet = SpreadsheetApp.create(FINDU_CONFIG.spreadsheetName);
    spreadsheetId = spreadsheet.getId();
    properties.setProperty('SPREADSHEET_ID', spreadsheetId);
  }

  let sheet = spreadsheet.getSheetByName(FINDU_CONFIG.sheetName);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(FINDU_CONFIG.sheetName);
  }

  const firstRow = sheet.getRange(1, 1, 1, FINDU_CONFIG.headers.length).getDisplayValues()[0];
  const isEmptyHeader = firstRow.every(function(value) {
    return value === '';
  });

  if (isEmptyHeader) {
    sheet.getRange(1, 1, 1, FINDU_CONFIG.headers.length).setValues([FINDU_CONFIG.headers]);
  } else {
    const isValidHeader = FINDU_CONFIG.headers.every(function(header, index) {
      return firstRow[index] === header;
    });

    if (!isValidHeader) {
      throw new Error('LostFound 시트의 1행 헤더가 올바르지 않습니다. 지정된 A~J 열 헤더를 확인해 주세요.');
    }
  }

  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, FINDU_CONFIG.headers.length)
    .setBackground('#eaf2ff')
    .setFontColor('#173c78')
    .setFontWeight('bold');
  sheet.setColumnWidth(1, 150);
  sheet.setColumnWidth(2, 90);
  sheet.setColumnWidth(3, 180);
  sheet.setColumnWidth(4, 130);
  sheet.setColumnWidth(5, 160);
  sheet.setColumnWidth(6, 110);
  sheet.setColumnWidth(7, 300);
  sheet.setColumnWidth(8, 180);
  sheet.setColumnWidth(9, 120);
  sheet.setColumnWidth(10, 170);

  const defaultSheet = spreadsheet.getSheetByName('시트1') || spreadsheet.getSheetByName('Sheet1');
  if (defaultSheet && defaultSheet.getSheetId() !== sheet.getSheetId() &&
      spreadsheet.getSheets().length > 1 && defaultSheet.getLastRow() === 0) {
    spreadsheet.deleteSheet(defaultSheet);
  }

  const setupResult = {
    spreadsheetName: spreadsheet.getName(),
    spreadsheetUrl: spreadsheet.getUrl(),
    sheetName: sheet.getName(),
    message: 'FindU 데이터베이스 설정이 완료되었습니다.'
  };
  Logger.log('FindU spreadsheet URL: ' + setupResult.spreadsheetUrl);
  return setupResult;
}

function getItems(filters) {
  const sheet = getSheet_();
  const lastRow = sheet.getLastRow();

  if (lastRow < 2) {
    return [];
  }

  const safeFilters = filters && typeof filters === 'object' ? filters : {};
  const keyword = normalizeText_(safeFilters.keyword || '', 80).toLowerCase();
  const type = String(safeFilters.type || '').trim();
  const category = String(safeFilters.category || '').trim();

  if (type && type !== 'lost' && type !== 'found') {
    throw new Error('올바르지 않은 게시물 구분입니다.');
  }
  if (category && FINDU_CONFIG.categories.indexOf(category) === -1) {
    throw new Error('올바르지 않은 카테고리입니다.');
  }

  const rows = sheet.getRange(2, 1, lastRow - 1, FINDU_CONFIG.headers.length).getDisplayValues();
  let items = rows.map(rowToItem_).filter(function(item) {
    return item.id !== '';
  });

  if (type) {
    items = items.filter(function(item) {
      return item.type === type;
    });
  }

  if (category) {
    items = items.filter(function(item) {
      return item.category === category;
    });
  }

  if (keyword) {
    items = items.filter(function(item) {
      const searchable = [item.itemName, item.location, item.description, item.category]
        .join(' ')
        .toLowerCase();
      return searchable.indexOf(keyword) !== -1;
    });
  }

  items.sort(function(a, b) {
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });

  const requestedLimit = Number(safeFilters.limit);
  if (Number.isFinite(requestedLimit) && requestedLimit > 0) {
    items = items.slice(0, Math.floor(requestedLimit));
  }

  return items;
}

function getItemById(id) {
  const itemId = normalizeText_(id, 40);
  if (!itemId) {
    throw new Error('게시물 ID가 필요합니다.');
  }

  const sheet = getSheet_();
  const rowNumber = findRowById_(sheet, itemId);
  if (!rowNumber) {
    throw new Error('요청한 게시물을 찾을 수 없습니다.');
  }

  const row = sheet.getRange(rowNumber, 1, 1, FINDU_CONFIG.headers.length).getDisplayValues()[0];
  return rowToItem_(row);
}

function addItem(data) {
  const item = validateItemData_(data);
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(10000);
    const sheet = getSheet_();
    const id = 'F' + Utilities.getUuid().replace(/-/g, '').slice(0, 10).toUpperCase();
    const status = item.type === 'lost' ? 'searching' : 'stored';
    const createdAt = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
    const row = [
      id,
      item.type,
      item.itemName,
      item.category,
      item.location,
      item.date,
      item.description,
      item.storageLocation,
      status,
      createdAt
    ].map(toSafeCell_);

    const nextRow = sheet.getLastRow() + 1;
    sheet.getRange(nextRow, 1, 1, FINDU_CONFIG.headers.length).setNumberFormat('@');
    sheet.getRange(nextRow, 1, 1, FINDU_CONFIG.headers.length).setValues([row]);
    SpreadsheetApp.flush();

    return {
      success: true,
      id: id,
      message: '게시물이 성공적으로 등록되었습니다.'
    };
  } catch (error) {
    throw new Error(error && error.message ? error.message : '게시물 등록 중 오류가 발생했습니다.');
  } finally {
    if (lock.hasLock()) {
      lock.releaseLock();
    }
  }
}

function adminLogin(password) {
  const savedPassword = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  if (!savedPassword) {
    throw new Error('관리자 비밀번호가 설정되지 않았습니다. Apps Script 스크립트 속성에 ADMIN_PASSWORD를 등록해 주세요.');
  }
  if (savedPassword.length < 12) {
    throw new Error('관리자 비밀번호는 보안을 위해 12자 이상으로 설정해 주세요.');
  }

  const inputPassword = String(password || '');
  if (!inputPassword || inputPassword !== savedPassword) {
    throw new Error('관리자 비밀번호가 올바르지 않습니다.');
  }

  const token = Utilities.getUuid() + Utilities.getUuid();
  CacheService.getScriptCache().put('FINDU_ADMIN_' + token, '1', FINDU_CONFIG.adminTokenSeconds);

  return {
    success: true,
    token: token,
    expiresIn: FINDU_CONFIG.adminTokenSeconds
  };
}

function adminLogout(token) {
  const safeToken = String(token || '');
  if (safeToken) {
    CacheService.getScriptCache().remove('FINDU_ADMIN_' + safeToken);
  }
  return { success: true };
}

function updateStatus(id, status, token) {
  assertAdmin_(token);

  const itemId = normalizeText_(id, 40);
  const nextStatus = String(status || '').trim();
  if (!itemId) {
    throw new Error('게시물 ID가 필요합니다.');
  }
  if (FINDU_CONFIG.statuses.indexOf(nextStatus) === -1) {
    throw new Error('올바르지 않은 게시물 상태입니다.');
  }

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const sheet = getSheet_();
    const rowNumber = findRowById_(sheet, itemId);
    if (!rowNumber) {
      throw new Error('수정할 게시물을 찾을 수 없습니다.');
    }

    sheet.getRange(rowNumber, 9).setNumberFormat('@').setValue(toSafeCell_(nextStatus));
    SpreadsheetApp.flush();
    return { success: true, message: '게시물 상태가 변경되었습니다.' };
  } finally {
    if (lock.hasLock()) {
      lock.releaseLock();
    }
  }
}

function updateItem(id, data, token) {
  assertAdmin_(token);
  const itemId = normalizeText_(id, 40);
  if (!itemId) {
    throw new Error('게시물 ID가 필요합니다.');
  }

  const item = validateItemData_(data);
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const sheet = getSheet_();
    const rowNumber = findRowById_(sheet, itemId);
    if (!rowNumber) {
      throw new Error('수정할 게시물을 찾을 수 없습니다.');
    }

    const currentStatus = sheet.getRange(rowNumber, 9).getDisplayValue();
    const nextStatus = data && data.status ? String(data.status).trim() : currentStatus;
    if (FINDU_CONFIG.statuses.indexOf(nextStatus) === -1) {
      throw new Error('올바르지 않은 게시물 상태입니다.');
    }

    const createdAt = sheet.getRange(rowNumber, 10).getDisplayValue();
    const row = [
      itemId,
      item.type,
      item.itemName,
      item.category,
      item.location,
      item.date,
      item.description,
      item.storageLocation,
      nextStatus,
      createdAt
    ].map(toSafeCell_);

    sheet.getRange(rowNumber, 1, 1, FINDU_CONFIG.headers.length).setNumberFormat('@').setValues([row]);
    SpreadsheetApp.flush();
    return { success: true, message: '게시물이 수정되었습니다.' };
  } finally {
    if (lock.hasLock()) {
      lock.releaseLock();
    }
  }
}

function deleteItem(id, token) {
  assertAdmin_(token);
  const itemId = normalizeText_(id, 40);
  if (!itemId) {
    throw new Error('게시물 ID가 필요합니다.');
  }

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const sheet = getSheet_();
    const rowNumber = findRowById_(sheet, itemId);
    if (!rowNumber) {
      throw new Error('삭제할 게시물을 찾을 수 없습니다.');
    }

    sheet.deleteRow(rowNumber);
    SpreadsheetApp.flush();
    return { success: true, message: '게시물이 삭제되었습니다.' };
  } finally {
    if (lock.hasLock()) {
      lock.releaseLock();
    }
  }
}

function validateItemData_(data) {
  if (!data || typeof data !== 'object') {
    throw new Error('등록할 데이터가 올바르지 않습니다.');
  }

  const item = {
    type: String(data.type || '').trim(),
    itemName: normalizeText_(data.itemName, 60),
    category: String(data.category || '').trim(),
    location: normalizeText_(data.location, 100),
    date: String(data.date || '').trim(),
    description: normalizeText_(data.description, 600),
    storageLocation: normalizeText_(data.storageLocation || '', 120)
  };

  if (item.type !== 'lost' && item.type !== 'found') {
    throw new Error('분실 또는 습득 구분을 선택해 주세요.');
  }
  if (!item.itemName) {
    throw new Error('물건명을 입력해 주세요.');
  }
  if (FINDU_CONFIG.categories.indexOf(item.category) === -1) {
    throw new Error('올바른 카테고리를 선택해 주세요.');
  }
  if (!item.location) {
    throw new Error('장소를 입력해 주세요.');
  }
  if (!isValidDate_(item.date)) {
    throw new Error('날짜를 YYYY-MM-DD 형식으로 입력해 주세요.');
  }
  if (!item.description) {
    throw new Error('상세 설명을 입력해 주세요.');
  }

  const publicText = [item.itemName, item.location, item.description, item.storageLocation].join(' ');
  if (hasSensitiveInfo_(publicText)) {
    throw new Error('전화번호, 이메일, 학생증 번호 등 개인정보로 보이는 숫자·문자열은 등록할 수 없습니다. 해당 내용을 삭제해 주세요.');
  }

  return item;
}

function hasSensitiveInfo_(value) {
  const text = String(value || '');
  const patterns = [
    /(?:^|[^0-9])01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}(?:[^0-9]|$)/,
    /(?:^|[^0-9])0\d{1,2}[\s.-]?\d{3,4}[\s.-]?\d{4}(?:[^0-9]|$)/,
    /(?:^|[^0-9])\d{6}[- ]?[1-4]\d{6}(?:[^0-9]|$)/,
    /(?:^|[^0-9])\d{8,10}(?:[^0-9]|$)/,
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i
  ];
  return patterns.some(function(pattern) {
    return pattern.test(text);
  });
}

function isValidDate_(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parts = value.split('-').map(Number);
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  return date.getFullYear() === parts[0] &&
    date.getMonth() === parts[1] - 1 &&
    date.getDate() === parts[2];
}

function normalizeText_(value, maxLength) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

function toSafeCell_(value) {
  const text = String(value === undefined || value === null ? '' : value);
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function rowToItem_(row) {
  return {
    id: String(row[0] || ''),
    type: String(row[1] || ''),
    itemName: String(row[2] || ''),
    category: String(row[3] || ''),
    location: String(row[4] || ''),
    date: String(row[5] || ''),
    description: String(row[6] || ''),
    storageLocation: String(row[7] || ''),
    status: String(row[8] || ''),
    createdAt: String(row[9] || '')
  };
}

function getSheet_() {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!spreadsheetId) {
    throw new Error('데이터베이스가 설정되지 않았습니다. Apps Script에서 setup()을 먼저 실행해 주세요.');
  }

  const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  const sheet = spreadsheet.getSheetByName(FINDU_CONFIG.sheetName);
  if (!sheet) {
    throw new Error('LostFound 시트를 찾을 수 없습니다. setup() 실행 여부를 확인해 주세요.');
  }

  return sheet;
}

function findRowById_(sheet, id) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return 0;
  }

  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
  for (let index = 0; index < ids.length; index++) {
    if (String(ids[index][0]) === id) {
      return index + 2;
    }
  }
  return 0;
}

function assertAdmin_(token) {
  const safeToken = String(token || '');
  if (!safeToken || !CacheService.getScriptCache().get('FINDU_ADMIN_' + safeToken)) {
    throw new Error('관리자 인증이 만료되었습니다. 다시 로그인해 주세요.');
  }
}
