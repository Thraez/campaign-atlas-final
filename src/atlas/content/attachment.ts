const ATTACHMENT =
  /\.(png|jpe?g|webp|gif|svg|avif|bmp|ogg|mp3|m4a|aac|wav|flac|3gp|webm|mp4|m4v|mov|mkv|ogv|pdf|canvas)$/i;
/** The link leads to a file, not a note. Only by a known ending: a note may be called "Mr.Vane". */
export const isAttachment = (target: string): boolean =>
  ATTACHMENT.test(target.split("#")[0].trim());
