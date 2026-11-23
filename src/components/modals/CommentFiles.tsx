import { UI } from '../../styles/Styles';
import { CommentFile } from '../../types/Schemas';
import { formatCommentFileSize, isStoredCommentFile, openCommentFile, opensCommentFileInTab } from '../../data/CommentFiles';
import { Icon } from '../ui/UiExports';

export function CommentFileChips({
  files,
  onRemove,
}: {
  files?: unknown[];
  onRemove?: (id: CommentFile['id']) => void;
}) {
  const known = (files || []).filter(isStoredCommentFile);
  if (!known.length) return null;

  const inner = (file: CommentFile) => (
    <>
      <Icon name="file" size={13} />
      <span style={UI.modal.commentFileName}>{file.name}</span>
      <span style={UI.modal.commentFileSize}>{formatCommentFileSize(file.size)}</span>
    </>
  );

  return (
    <div style={UI.modal.commentFileRow}>
      {known.map((file) => onRemove ? (
        <div key={file.id} style={UI.modal.commentFileChip}>
          {inner(file)}
          <button
            type="button"
            onClick={() => onRemove(file.id)}
            className="fk-hover-danger-soft"
            title="Убрать файл"
            aria-label={`Убрать файл ${file.name}`}
            style={UI.modal.commentFileRemove}
          >
            <Icon name="x" size={12} />
          </button>
        </div>
      ) : (
        <button
          key={file.id}
          type="button"
          onClick={() => openCommentFile(file)}
          className="fk-hover-subtle"
          title={opensCommentFileInTab(file) ? 'Открыть в новой вкладке' : 'Скачать'}
          style={UI.modal.commentFileChip}
        >
          {inner(file)}
        </button>
      ))}
    </div>
  );
}
