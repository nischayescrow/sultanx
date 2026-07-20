import toast from "react-hot-toast";
import { FiPlus } from "react-icons/fi";
import { LuRefreshCcw } from "react-icons/lu";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import { IoSearch } from "react-icons/io5";
import { useEffect, useRef, useState } from "react";
import BlockLoader from "../components/common/loader/BlockLoader";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import CircularProgress from "@mui/material/CircularProgress";
import MyDialog from "../components/ui/MyDialog";
import ActionButtons from "../components/ui/ActionButtons";
import {
  addQuestion,
  deleteQuestion,
  editQuestion,
  fetchQuestionById,
  searchQuestions,
} from "../features/feedback-question/services/feedback-question.service";
import type {
  FeedbackQueDoc,
  FeedbackQueFullDoc,
} from "../features/feedback-question/types/feedback-question.type";
import {
  AddQuestionSchema,
  EditQuestionSchema,
  type AddQuestionSchemaType,
} from "../features/feedback-question/schemas/feedback-question.schema";
import Switch from "@mui/material/Switch";
import FormControl from "@mui/material/FormControl";
import InputLabel from "@mui/material/InputLabel";
import Select from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
import { IoMdClose } from "react-icons/io";
import { PaginationOption } from "../components/common/Constants";
import TranslationsBox from "../components/ui/TranslationsBox";
import type { LocalizedTextType } from "../types/common.type";
import { FaTrash } from "react-icons/fa";

const FeedbackQuestion = () => {
  let debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingQue, setFetchingQue] = useState(false);
  const [searchText, setSearchText] = useState("");

  const [totalQue, setTotalQue] = useState<number>(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [questions, setQuestions] = useState<FeedbackQueDoc[]>([]);
  const [addDialog, setAddDialog] = useState(false);
  const [editDialog, setEditDialog] = useState<{
    status: boolean;
    actionType: "view" | "edit" | "delete" | null;
    id: string | null;
  }>({
    status: false,
    actionType: null,
    id: null,
  });
  const [fbOptions, setFbOptions] = useState<Record<number, string>>({});
  const [fetchedDoc, setFetchedDoc] = useState<FeedbackQueFullDoc | null>(null);

  const columns: GridColDef[] = [
    {
      field: "id",
      headerName: "Id",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
      renderCell: ({ value }) => (
        <div className="w-full h-full flex justify-center items-center">
          {value}
        </div>
      ),
    },
    {
      field: "questionType",
      headerName: "Question Type",
      headerAlign: "left",
      width: 150,
      renderCell: ({ value }) => (
        <div className="w-full h-full flex justify-start items-center">
          {value === 0 && <p className="">String</p>}
          {value === 1 && <p className="">Checkbox</p>}
          {value === 2 && <p className="">Radio</p>}
        </div>
      ),
    },
    {
      field: "question",
      headerName: "Question",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 300,
      renderCell: ({ value }) => (
        <div className="w-full h-full flex justify-start items-center">
          {value}
        </div>
      ),
    },
    {
      field: "options",
      headerName: "Options",
      headerAlign: "left",
      width: 200,
      renderCell: ({ value }) => (
        <ul className="w-full h-full flex flex-col items-start py-2.5">
          {value ? (
            Object.keys(value).map((op: string) => (
              <p className="flex justify-start items-center gap-1">
                <span>{op}</span>
                <span>:</span>
                <span>{value[op]}</span>
              </p>
            ))
          ) : (
            <p className="text-center"></p>
          )}
        </ul>
      ),
    },
    {
      field: "isActive",
      headerName: "Is Active",
      type: "boolean",
      width: 130,
      headerAlign: "center",
      align: "center",
      renderCell: ({ value }) => (
        <>
          {value ? (
            <p className="text-green-600 font-semibold">Active</p>
          ) : (
            <p className="text-slate-500 font-semibold">Not Active</p>
          )}
        </>
      ),
    },
    {
      field: "createdAt",
      headerName: "Created At",
      type: "string",
      width: 180,
      headerAlign: "left",
      align: "left",
      renderCell: ({ value }) => (
        <div className="w-full h-full flex justify-start items-center">
          {new Date(value).toLocaleString("en-IN")}
        </div>
      ),
    },
    {
      field: "updatedAt",
      headerName: "Updated At",
      type: "string",
      width: 180,
      headerAlign: "left",
      align: "left",
      renderCell: ({ value }) => (
        <div className="w-full h-full flex justify-start items-center">
          {new Date(value).toLocaleString("en-IN")}
        </div>
      ),
    },
    {
      field: "actions",
      headerName: "Actions",
      width: 70,
      headerAlign: "center",
      align: "center",
      sortable: false,
      filterable: false,
      renderCell: (params) => {
        return (
          <div className="w-full h-full flex justify-center items-center">
            <ActionButtons
              rowId={params.row.id}
              method={setEditDialog}
              fullSize={false}
            />
          </div>
        );
      },
    },
  ];

  const searchQuestion = async (text: string = "") => {
    setLoading(true);
    try {
      const getRes = await searchQuestions(
        text,
        paginationModel.pageSize,
        paginationModel.page,
      );

      setTotalQue(getRes.data.total);
      setQuestions(getRes.data.data);
    } catch (error: any) {
      setQuestions([]);
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setTimeout(() => {
        setLoading(false);
      }, 300);
    }
  };

  const handleQueSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(async () => {
      await searchQuestion(text);
    }, 500);
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await searchQuestion(searchText);
  };

  useEffect(() => {
    handleQueSearch(searchText);
  }, [paginationModel, searchText]);

  // <==================== Add user ====================>

  let {
    control: addQueControl,
    handleSubmit: addQueSubmit,
    getValues: getQueSubmit,
    setValue: setQueSubmit,
    reset: addQueReset,
    formState: { errors: addQueError },
  } = useForm({
    resolver: zodResolver(AddQuestionSchema),
    defaultValues: {
      question: "",
      questionType: -1,
      options: {},
    },
  });

  const openAddDialog = () => {
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addQueReset();
      setFbOptions({});
    }
  };

  const handleAddQuestion = async (data: AddQuestionSchemaType) => {
    let payload: AddQuestionSchemaType = {
      question: data.question,
      questionType: data.questionType,
      options: {},
    };

    if (data.options && Object.keys(data.options).length > 0) {
      let key = 1;
      for (let op in data.options) {
        payload.options = { ...payload.options, [key]: data.options[op] };
        key++;
      }
    }

    setAdding(true);
    try {
      const addLevelRes = await addQuestion(payload);
      if (addLevelRes.status === 201) {
        toast.success(addLevelRes.data.message);
        handleQueSearch(searchText);
        closeAddDialog();
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setTimeout(() => {
        setAdding(false);
      }, 300);
    }
  };

  // <==================== Edit Mode ====================>
  let {
    control: editQueControl,
    handleSubmit: editQueSubmit,
    reset: editQueReset,
    getValues: editQueGetVal,
    setValue: editQueSetVal,
    formState: { errors: editQueError },
  } = useForm({
    resolver: zodResolver(EditQuestionSchema),
    defaultValues: {
      isActive: false,
      question: "",
      questionType: -1,
      options: {},
    },
  });

  const openEditDialog = async (question_id: string) => {
    setFetchingQue(true);
    try {
      if (question_id) {
        const fetchQuestion = await fetchQuestionById(question_id);

        if (fetchQuestion?.data?.data) {
          const Options: Record<number, string> = {};

          if (fetchQuestion.data.data.options !== undefined) {
            Object.entries(
              fetchQuestion.data.data.options as Record<
                number,
                LocalizedTextType
              >,
            ).forEach(([key, val]) => {
              Options[parseInt(key)] = val.en;
            });
          }

          setFetchedDoc(fetchQuestion.data.data);

          editQueSetVal("question", fetchQuestion.data.data.question.en);
          editQueSetVal("isActive", fetchQuestion.data.data.isActive);
          editQueSetVal("questionType", fetchQuestion.data.data.questionType);
          editQueSetVal("options", Options);
          setFbOptions(Options);
        }
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setFetchingQue(false);
    }
  };

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({
        status: false,
        actionType: null,
        id: null,
      });
      editQueReset();
      setFbOptions({});
    }
  };

  const handleSaveQuetion = async (data: any) => {
    if (!editDialog.id) {
      toast.error("Question id not found!");
      return;
    }

    setAdding(true);
    try {
      const editLevelRes = await editQuestion(editDialog.id, data);
      if (editLevelRes.status === 200) {
        toast.success(editLevelRes.data.message);
        handleQueSearch(searchText);
        closeEditDialog();
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setAdding(false);
    }
  };

  const addNewQuestionOption = () => {
    let currState =
      editDialog.actionType === "edit"
        ? editQueGetVal("options")
        : getQueSubmit("options");
    let newKey = 1;

    if (currState && Object.keys(currState).length > 0) {
      const keys = Object.keys(currState).map((k) => parseInt(k));

      keys.sort((a, b) => a - b);

      newKey = keys[keys.length - 1] + 1;
    }

    setFbOptions({ ...currState, [newKey]: "" });
  };

  const removeQuestionOption = (opKey: string) => {
    let currState =
      editDialog.actionType === "edit"
        ? editQueGetVal("options")
        : getQueSubmit("options");

    if (currState && Object.hasOwn(currState, opKey)) {
      const filteredEntries = Object.entries(currState).filter(
        ([key]) => key !== opKey,
      );

      const freshObject = Object.fromEntries(filteredEntries);
      setFbOptions(freshObject);
    }
  };

  useEffect(() => {
    editDialog.actionType === "edit"
      ? editQueSetVal("options", fbOptions)
      : setQueSubmit("options", fbOptions);

    for (let key in fbOptions) {
      editQueSetVal(`options.${key}`, fbOptions[key]);
    }
  }, [fbOptions]);
  const handleDeleteQuestion = async () => {
    if (!editDialog.id) {
      toast.error("Question id not found!");
      return;
    }

    setAdding(true);
    try {
      const delLevelRes = await deleteQuestion(editDialog.id);
      if (delLevelRes.status === 200) {
        toast.success(delLevelRes.data.message);
        handleQueSearch(searchText);
        closeEditDialog();
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setAdding(false);
    }
  };

  useEffect(() => {
    if (editDialog && editDialog.status && editDialog.id) {
      switch (editDialog.actionType) {
        case "edit": {
          openEditDialog(editDialog.id);
          break;
        }
        case "delete": {
          break;
        }
      }
    }
  }, [editDialog]);

  return (
    <div className="flex-1 flex flex-col">
      {/* header */}
      <div
        className="m-6 p-4 flex items-center justify-between mb-5 rounded-sm"
        style={{
          boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)",
        }}
      >
        <div>
          <p className="text-xl font-bold">Feedback Questions</p>
          <p>Manage your feedback questions</p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            className="bg-primary text-center cursor-pointer px-2 py-1 rounded-sm text-white flex items-center gap-1 text-lg"
            onClick={handleRefresh}
          >
            <LuRefreshCcw />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Question Table */}
      <div className={`flex-1 flex flex-col px-6 pb-6`}>
        {/* Search Question.. */}
        <div className="flex items-center justify-between gap-3 m-4 ms-0">
          <div className="relative w-full min-w-[280px] max-w-[480px]">
            <input
              type="text"
              value={searchText}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                setSearchText(event.target.value)
              }
              className="border border-slate-200 rounded-sm h-10 px-10 w-full placeholder:font-semibold placeholder:text-sm"
              placeholder="Search for level..."
            />

            <button
              type="button"
              className="h-10 px-2.5 rounded-sm absolute left-0 top-0 cursor-pointer hover:scale-105 flex items-center"
            >
              <IoSearch className="text-lg" />
            </button>
          </div>

          <button
            type="button"
            className="bg-primary text-center cursor-pointer h-10 px-3 rounded-sm text-white flex items-center gap-1 shrink-0"
            onClick={openAddDialog}
          >
            <FiPlus />
            <span>Add Question</span>
          </button>
        </div>

        {/* Question Data grid */}
        <div className="relative flex flex-1 border border-slate-200 rounded-sm">
          {loading ? (
            <BlockLoader />
          ) : (
            <Paper
              sx={{
                "&.MuiPaper-root": {
                  flex: 1,
                  boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)",
                  maxWidth: "100%",
                  overflowX: "auto",
                },
              }}
            >
              <DataGrid
                rows={questions}
                rowCount={totalQue}
                columns={columns}
                paginationMode="server"
                paginationModel={paginationModel}
                onPaginationModelChange={setPaginationModel}
                pageSizeOptions={PaginationOption}
                disableRowSelectionOnClick
                checkboxSelection
                sx={{ border: 0 }}
                getRowHeight={() => "auto"}
              />
            </Paper>
          )}
        </div>
      </div>

      {/* Add Question dialog */}
      <MyDialog
        onClose={closeAddDialog}
        open={addDialog}
        headerText="Add Question"
      >
        <form
          className="w-lg p-7 bg-white rounded-sm shadow-md"
          onSubmit={addQueSubmit(handleAddQuestion)}
        >
          {/* Question Type */}
          <div className="mb-3">
            <Controller
              name="questionType"
              control={addQueControl}
              render={({ field: { onChange, value, name } }) => (
                <FormControl fullWidth size="small">
                  <InputLabel id="question-type-select-label">
                    Question Type
                  </InputLabel>
                  <Select
                    name={name}
                    labelId="question-type-select-label"
                    id="question-type-select"
                    value={value}
                    label="Question Type"
                    onChange={onChange}
                    disabled={adding}
                  >
                    <MenuItem value={-1}>
                      <p className="">Select Question Type</p>
                    </MenuItem>
                    <MenuItem value={0}>
                      <p className="">String</p>
                    </MenuItem>
                    <MenuItem value={1}>
                      <p className="">Checkbox</p>
                    </MenuItem>
                    <MenuItem value={2}>
                      <p className="">Radio</p>
                    </MenuItem>
                  </Select>
                  <p className="min-h-5 text-sm text-red-600">
                    {addQueError.questionType
                      ? addQueError.questionType.message
                      : ""}
                  </p>
                </FormControl>
              )}
            />
          </div>

          {/* Question */}
          <div className="mb-3">
            <Controller
              name="question"
              control={addQueControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="text"
                    fullWidth
                    size="small"
                    label="Question"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addQueError.question ? addQueError.question.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          {/* Options */}
          <div className="mb-7">
            <div className="flex items-center justify-between mb-4">
              <p className="font-semibold mb-3">Options:</p>
              <Button
                variant="contained"
                disabled={adding}
                onClick={addNewQuestionOption}
              >
                +Add Option
              </Button>
            </div>

            <ul>
              {fbOptions &&
                Object.keys(fbOptions).map((op) => (
                  <li className="mb-3 flex items-center gap-2">
                    <div className="flex-1">
                      <Controller
                        name={`options.${op}`}
                        control={addQueControl}
                        render={({ field: { onChange, value, name } }) => (
                          <div className="flex flex-col">
                            <TextField
                              type="text"
                              fullWidth
                              size="small"
                              label="Option"
                              variant="outlined"
                              name={name}
                              value={value}
                              onChange={onChange}
                              disabled={adding}
                            />
                            <p className="min-h-5 text-sm text-red-600">
                              {addQueError?.options?.[op]
                                ? addQueError?.options?.[op].message
                                : ""}
                            </p>
                          </div>
                        )}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => removeQuestionOption(op)}
                      disabled={adding}
                      className="-mt-5 p-2 cursor-pointer disabled:text-slate-300 disabled:cursor-default"
                    >
                      <IoMdClose className="text-red-600 w-6 h-6" />
                    </button>
                  </li>
                ))}
            </ul>
          </div>

          <div className="mb-4 flex gap-7">
            <Button
              fullWidth
              type="button"
              variant="contained"
              color="error"
              onClick={closeAddDialog}
              disabled={adding}
            >
              Cancel
            </Button>
            <Button
              fullWidth
              type="submit"
              variant="contained"
              disabled={adding}
            >
              <div className="flex items-center gap-2">
                {adding && (
                  <CircularProgress
                    size="20px"
                    sx={{
                      "&.MuiCircularProgress-root": {
                        animationDuration: "500ms",
                        color: "white",
                      },
                    }}
                  />
                )}
                {adding ? "Adding..." : "Add Question"}
              </div>
            </Button>
          </div>
        </form>
      </MyDialog>

      {/* Edit Question dialog */}
      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "edit"}
        headerText="Edit Question"
      >
        <div className="relative">
          {fetchingQue && <BlockLoader />}

          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            onSubmit={editQueSubmit(handleSaveQuetion)}
          >
            {/* Question Type */}
            <div className="mb-3">
              <Controller
                name="questionType"
                control={editQueControl}
                render={({ field: { onChange, value, name } }) => (
                  <FormControl fullWidth size="small">
                    <InputLabel id="question-type-select-label">
                      Question Type
                    </InputLabel>

                    <Select
                      name={name}
                      labelId="question-type-select-label"
                      id="question-type-select"
                      value={value}
                      label="Question Type"
                      onChange={onChange}
                      disabled={adding}
                    >
                      <MenuItem value={-1}>
                        <p className="">Select Question Type</p>
                      </MenuItem>
                      <MenuItem value={0}>
                        <p className="">String</p>
                      </MenuItem>
                      <MenuItem value={1}>
                        <p className="">Checkbox</p>
                      </MenuItem>
                      <MenuItem value={2}>
                        <p className="">Radio</p>
                      </MenuItem>
                    </Select>
                    <p className="min-h-5 text-sm text-red-600">
                      {editQueError.questionType
                        ? editQueError.questionType.message
                        : ""}
                    </p>
                  </FormControl>
                )}
              />
            </div>

            {/* Question */}
            <div className="mb-5">
              <Controller
                name="question"
                control={editQueControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="Question"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="text-sm text-red-600">
                      {editQueError.question
                        ? editQueError.question.message
                        : ""}
                    </p>

                    <TranslationsBox
                      data={fetchedDoc ? fetchedDoc.question : null}
                    />
                  </>
                )}
              />
            </div>

            {/* Options */}
            <div className="mb-7">
              <div className="flex items-center justify-between mb-4">
                <p className="font-semibold mb-3">Options:</p>
                <Button
                  variant="contained"
                  disabled={adding}
                  onClick={addNewQuestionOption}
                >
                  +Add Option
                </Button>
              </div>

              <ul>
                {fbOptions &&
                  Object.keys(fbOptions).map((op) => (
                    <li className="mb-3 flex items-center gap-2">
                      <div className="flex-1">
                        <Controller
                          name={`options.${op}`}
                          control={editQueControl}
                          render={({ field: { onChange, value, name } }) => (
                            <div className="flex flex-col">
                              <TextField
                                type="text"
                                fullWidth
                                size="small"
                                label="Option"
                                variant="outlined"
                                name={name}
                                value={value}
                                onChange={onChange}
                                disabled={adding}
                              />
                              <p className="text-sm text-red-600">
                                {editQueError?.options?.[op]
                                  ? editQueError?.options?.[op].message
                                  : ""}
                              </p>
                              <TranslationsBox
                                data={
                                  fetchedDoc?.options?.[parseInt(op)] ?? null
                                }
                              />
                            </div>
                          )}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => removeQuestionOption(op)}
                        disabled={adding}
                        className="-mt-5 p-2 cursor-pointer disabled:text-slate-300 disabled:cursor-default"
                      >
                        <FaTrash className="text-red-600 text-lg" />
                      </button>
                    </li>
                  ))}
              </ul>
            </div>

            {/* Is Active */}
            <div className="mb-5 flex items-center gap-3">
              <p className="">Is Active:</p>
              <Controller
                name="isActive"
                control={editQueControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <Switch
                      checked={value ? true : false}
                      name={name}
                      onChange={onChange}
                      slotProps={{ input: { "aria-label": "controlled" } }}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editQueError.isActive
                        ? editQueError.isActive.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="mb-7 flex gap-7">
              <Button
                fullWidth
                type="button"
                variant="contained"
                color="error"
                onClick={closeEditDialog}
                disabled={adding}
              >
                Cancel
              </Button>
              <Button
                fullWidth
                type="submit"
                variant="contained"
                disabled={adding}
              >
                <div className="flex items-center gap-2">
                  {adding && (
                    <CircularProgress
                      size="20px"
                      sx={{
                        "&.MuiCircularProgress-root": {
                          animationDuration: "500ms",
                          color: "white",
                        },
                      }}
                    />
                  )}
                  {adding ? "Saving..." : "Save Question"}
                </div>
              </Button>
            </div>
          </form>
        </div>
      </MyDialog>

      {/* Delete Question confirmation */}
      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "delete"}
        headerText="Delete Question"
      >
        <div className="w-lg p-7">
          <p className="mb-4 text-lg font-semibold">Are you sure?</p>
          <p className="mb-4 text-sm text-red-600">
            <span className="font-semibold mr-2">Note:</span> If users have
            given the answer of this question then it might break the game!!
          </p>

          {/* Action buttons */}
          <div className=" flex gap-7">
            <Button
              fullWidth
              type="button"
              variant="contained"
              color="error"
              onClick={closeEditDialog}
              disabled={adding}
            >
              Cancel
            </Button>
            <Button
              fullWidth
              type="button"
              variant="contained"
              disabled={adding}
              onClick={handleDeleteQuestion}
            >
              <div className="flex items-center gap-2">
                {adding && (
                  <CircularProgress
                    size="20px"
                    sx={{
                      "&.MuiCircularProgress-root": {
                        animationDuration: "500ms",
                        color: "white",
                      },
                    }}
                  />
                )}
                {adding ? "Deleting..." : "Delete Question"}
              </div>
            </Button>
          </div>
        </div>
      </MyDialog>
    </div>
  );
};

export default FeedbackQuestion;
