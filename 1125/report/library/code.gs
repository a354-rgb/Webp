
const SPREADSHEET_ID = "여기에_스프레드시트_ID";
const SHEET_NAME = "예약정보";
const TOTAL_SEATS = 50;

const HEADERS = [
  "사용자명",
  "좌석 번호",
  "잔여 좌석수",
  "인증 번호"
];

function doGet() {
  return HtmlService.createHtmlOutputFromFile("index")
    .setTitle("도서관 좌석 예약");
}

function getSheet() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sheet = ss.getSheetByName(SHEET_NAME);

  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
  } else {
    const header = sheet
      .getRange(1, 1, 1, 4)
      .getDisplayValues()[0];

    if (header.join(",") !== HEADERS.join(",")) {
      throw new Error("DB 헤더가 올바르지 않습니다.");
    }
  }

  return sheet;
}

// 예약 데이터 읽기
function getReservations(sheet) {
  const lastRow = sheet.getLastRow();

  if (lastRow <= 1) {
    return [];
  }

  return sheet
    .getRange(2, 1, lastRow - 1, 4)
    .getDisplayValues()
    .map((row, index) => ({
      rowNumber: index + 2,
      userName: row[0],
      seatNumber: Number(row[1]),
      authNumber: row[3]
    }))
    .filter(row =>
      row.userName !== "" &&
      row.seatNumber >= 1 &&
      row.seatNumber <= TOTAL_SEATS
    );
}

// 잔여 좌석 수 갱신
function updateRemaining(sheet, reservations) {
  const remaining = TOTAL_SEATS - reservations.length;
  const lastRow = sheet.getLastRow();

  if (lastRow > 1) {
    sheet
      .getRange(2, 3, lastRow - 1, 1)
      .setValue(remaining);
  }

  return remaining;
}

// 좌석 현황 조회
function getSeatStatus() {
  const sheet = getSheet();
  const reservations = getReservations(sheet);

  return {
    totalSeats: TOTAL_SEATS,
    remainingSeats: TOTAL_SEATS - reservations.length,
    bookedSeats: reservations.map(r => r.seatNumber)
  };
}

// 예약하기
function reserveSeat(userName, seatNumber, authNumber) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {
    const sheet = getSheet();

    userName = String(userName || "").trim();
    authNumber = String(authNumber || "").trim();
    seatNumber = Number(seatNumber);

    if (!userName) {
      throw new Error("사용자명을 입력해주세요.");
    }

    if (!Number.isInteger(seatNumber) ||
        seatNumber < 1 ||
        seatNumber > TOTAL_SEATS) {
      throw new Error("좌석을 선택해주세요.");
    }

    if (!/^[0-9]{4,12}$/.test(authNumber)) {
      throw new Error("인증 번호는 숫자 4~12자리로 입력해주세요.");
    }

    const reservations = getReservations(sheet);
    const remaining = TOTAL_SEATS - reservations.length;

    if (remaining <= 0) {
      throw new Error("예약 가능한 좌석이 없습니다.");
    }

    if (reservations.some(r => r.seatNumber === seatNumber)) {
      throw new Error("이미 예약된 좌석입니다.");
    }

    if (reservations.some(r => r.authNumber === authNumber)) {
      throw new Error("이미 사용 중인 인증 번호입니다. 다른 번호를 입력해주세요.");
    }

    sheet.appendRow([
      userName,
      seatNumber,
      remaining - 1,
      authNumber
    ]);

    const updated = getReservations(sheet);
    updateRemaining(sheet, updated);

    return {
      success: true,
      message: "예약이 완료되었습니다.",
      seatNumber: seatNumber,
      remainingSeats: TOTAL_SEATS - updated.length
    };

  } finally {
    lock.releaseLock();
  }
}

// 인증 번호로 예약 조회
function findReservation(authNumber) {
  authNumber = String(authNumber || "").trim();

  if (!/^[0-9]{4,12}$/.test(authNumber)) {
    throw new Error("인증 번호를 4~12자리 숫자로 입력해주세요.");
  }

  const sheet = getSheet();
  const reservations = getReservations(sheet);

  const reservation = reservations.find(
    r => r.authNumber === authNumber
  );

  if (!reservation) {
    throw new Error("일치하는 예약 정보가 없습니다.");
  }

  return {
    userName: reservation.userName,
    seatNumber: reservation.seatNumber,
    remainingSeats: TOTAL_SEATS - reservations.length
  };
}

// 인증 번호로 예약 취소
function cancelReservation(authNumber) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {
    authNumber = String(authNumber || "").trim();

    if (!/^[0-9]{4,12}$/.test(authNumber)) {
      throw new Error("인증 번호를 4~12자리 숫자로 입력해주세요.");
    }

    const sheet = getSheet();
    const reservations = getReservations(sheet);

    const reservation = reservations.find(
      r => r.authNumber === authNumber
    );

    if (!reservation) {
      throw new Error("일치하는 예약 정보가 없습니다.");
    }

    // 해당 예약 행 삭제
    sheet.deleteRow(reservation.rowNumber);

    const updated = getReservations(sheet);
    const remaining = updateRemaining(sheet, updated);

    SpreadsheetApp.flush();

    return {
      success: true,
      message: "예약이 취소되었습니다.",
      seatNumber: reservation.seatNumber,
      remainingSeats: remaining
    };

  } finally {
    lock.releaseLock();
  }
}
