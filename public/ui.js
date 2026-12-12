export const ui = {
  en: {
    shelf:'Our story shelf', library:'Bookshelf', parentWorkspace:'Parent workspace', choose:'Pick a story',
    all:'All stories', favorites:'Favourites', addFavorite:'Add to favourites',
    removeFavorite:'Remove from favourites', read:'Read story', again:'Read again',
    continue:'Continue reading', restart:'Start over', empty:'Your favourite stories will appear here.',
    language:'Story language', saved:'Reading progress and favourites are saved on this device.',
    unsaved:'This browser cannot save your reading progress. You can still enjoy the stories.',
    readToMe:'Read to me', stop:'Stop reading', ready: voice => voice + ' · Female AI narrator',
    reading:'Reading this passage…', loading:'Loading narration…',
    waiting:'Turn the page to keep listening.',
    failed:'Audio could not start. Tap Read to me to try again.',
    back:'Back', next:'Turn the page', finish:'Finish story', storyPage:'Story page',
    loadError:'The story could not load. Please try again.',
    shelfError:'The bookshelf could not load. Please refresh to try again.',
    count: count => count === 1 ? '1 story' : count + ' stories',
    pages: count => count + ' pages',
    progress: (page, total) => 'Page ' + page + ' of ' + total,
    continuePage: page => 'Continue from page ' + page,
    signOut: 'Sign out',
    onboardingEyebrow: 'Welcome to Papercraft Studio',
    onboardingTitle: 'Create your first bilingual storybook',
    onboardingSteps: [
      'Choose a familiar folk or family story in English or Vietnamese.',
      'Review the bilingual script, scene actions, and cut-paper animations step by step.',
      'Publish your chosen version and read or listen together on any device.'
    ],
    onboardingCta: 'Create your first story'
  },
  vi: {
    shelf:'Tủ sách của bé', library:'Tủ sách', parentWorkspace:'Góc phụ huynh', choose:'Chọn một câu chuyện',
    all:'Tất cả truyện', favorites:'Yêu thích', addFavorite:'Thêm vào yêu thích',
    removeFavorite:'Bỏ yêu thích', read:'Đọc truyện', again:'Đọc lại',
    continue:'Đọc tiếp', restart:'Đọc từ đầu', empty:'Những truyện bé yêu thích sẽ xuất hiện ở đây.',
    language:'Ngôn ngữ truyện', saved:'Trang đang đọc và truyện yêu thích được lưu trên thiết bị này.',
    unsaved:'Trình duyệt chưa lưu được trang đang đọc. Bé vẫn có thể đọc truyện bình thường.',
    readToMe:'Đọc cho bé nghe', stop:'Dừng đọc', ready: voice => voice + ' · Giọng kể nữ AI',
    reading:'Đang đọc đoạn này…', loading:'Đang tải giọng đọc…',
    waiting:'Lật trang để nghe tiếp nhé.',
    failed:'Chưa phát được âm thanh. Nhấn Đọc cho bé nghe để thử lại.',
    back:'Quay lại', next:'Lật trang', finish:'Đọc xong', storyPage:'Trang truyện',
    loadError:'Chưa tải được truyện. Vui lòng thử lại.',
    shelfError:'Chưa tải được tủ sách. Vui lòng tải lại trang.',
    count: count => count + ' truyện',
    pages: count => count + ' trang',
    progress: (page, total) => 'Trang ' + page + ' / ' + total,
    continuePage: page => 'Đọc tiếp từ trang ' + page,
    signOut: 'Đăng xuất',
    onboardingEyebrow: 'Chào mừng đến với Papercraft Studio',
    onboardingTitle: 'Tạo cuốn truyện song ngữ đầu tiên',
    onboardingSteps: [
      'Chọn một câu chuyện quen thuộc bằng tiếng Anh hoặc tiếng Việt.',
      'Duyệt lời kể song ngữ, cảnh diễn và hoạt ảnh cắt giấy theo từng bước.',
      'Xuất bản phiên bản ưng ý để đọc và nghe cùng bé trên mọi thiết bị.'
    ],
    onboardingCta: 'Tạo truyện đầu tiên'
  }
};
