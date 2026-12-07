import { useState } from "react";
import { IoMdClose } from "react-icons/io";
import { LanguagesName, type LocalizedTextType } from "../../types/common.type";
import toast from "react-hot-toast";
import { FaRegCopy } from "react-icons/fa";

const TranslationsBox = ({
  data,
  isMultiline = false,
}: {
  data: LocalizedTextType | null;
  isMultiline?: boolean;
}) => {
  const [showBox, setShowBox] = useState<boolean>(false);

  const onClose = () => setShowBox(false);
  const onOpen = () => setShowBox(true);

  const copyToClipboard = async (text: string) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        toast.success("Text copied in clipboard");
      } else {
        toast.error("Can't copy this text!!");
      }
    } catch (error) {
      console.log(error);
      toast.error("Error occured while copying text!!");
    }
  };

  return (
    <div className="">
      <div className=" w-full flex justify-end">
        {!showBox && (
          <button
            type="button"
            className="text-xs underline text-blue-600 cursor-pointer"
            onClick={onOpen}
          >
            Translations
          </button>
        )}
      </div>

      {showBox && (
        <div className="relative mt-3 border border-[var(--line-soft)] rounded-sm p-2">
          {data ? (
            <table className="w-full">
              <thead>
                <tr>
                  <th className="min-w-22 text-left p-2">Language</th>
                  <th className="w-full text-left p-2">Translation</th>
                </tr>
                {showBox && (
                  <button
                    type="button"
                    className="absolute top-0 right-0 p-2 text-xl cursor-pointer"
                    onClick={onClose}
                  >
                    <IoMdClose />
                  </button>
                )}
              </thead>
              <tbody>
                {(Object.keys(data) as Array<keyof LocalizedTextType>).map(
                  (key) => (
                    <tr key={`TanslationBox-${data[key]}`}>
                      <td className="p-2 text-[var(--text-dim)]">
                        {LanguagesName[key]}
                      </td>
                      <td className="p-2">
                        <div className="relative">
                          {isMultiline ? (
                            <textarea
                              value={data[key] ?? ""}
                              disabled
                              className="w-full min-h-24 pe-9 text-lg px-3.5 py-1 border border-[var(--line-soft)] rounded-sm disabled:text-[var(--text-dim)] font-noto-naskh"
                            />
                          ) : (
                            <input
                              type="text"
                              value={data[key] ?? ""}
                              disabled
                              className="h-10 w-full text-lg ps-3.5 pe-9 py-1 border border-[var(--line-soft)] rounded-sm disabled:text-[var(--text-dim)] font-noto-naskh"
                            />
                          )}

                          <button
                            type="button"
                            onClick={() => copyToClipboard(data[key])}
                            className="h-10 text-lg px-2 absolute top-0 right-0 cursor-pointer"
                          >
                            <FaRegCopy />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          ) : (
            <p>No Data</p>
          )}
        </div>
      )}
    </div>
  );
};

export default TranslationsBox;
