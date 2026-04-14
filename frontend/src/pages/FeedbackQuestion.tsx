import MenuItem from "@mui/material/MenuItem";
import toast from "react-hot-toast";
import { FiPlus } from "react-icons/fi";
import { LuFilter } from "react-icons/lu";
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
import InputLabel from "@mui/material/InputLabel";
import FormControl from "@mui/material/FormControl";
import Select from "@mui/material/Select";
import {
  addQuestion,
  deleteQuestion,
  editQuestion,
  fetchQuestionById,
  searchQuestions,
} from "../features/feedback-question/services/feedback-question.service";
import type { FeedbackQueDoc } from "../features/feedback-question/types/feedback-question.type";
import {
  AddQuestionSchema,
  EditQuestionSchema,
  type AddQuestionSchemaType,
} from "../features/feedback-question/schemas/feedback-question.schema";
import Switch from "@mui/material/Switch";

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

  const columns: GridColDef[] = [
    {
      field: "id",
      headerName: "Id",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "question",
      headerName: "Question",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 300,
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
      renderCell: (params) =>
        `${new Date(params.value).toLocaleString("en-IN")}`,
    },
    {
      field: "updatedAt",
      headerName: "Updated At",
      type: "string",
      width: 180,
      headerAlign: "left",
      align: "left",
      renderCell: (params) =>
        `${new Date(params.value).toLocaleString("en-IN")}`,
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
        return <ActionButtons rowId={params.row.id} method={setEditDialog} />;
      },
    },
  ];

  // <==================== GetAllUsers OR SearchUser ====================>
  const searchQuestion = async (text: string = "") => {
    setLoading(true);
    const getRes = await searchQuestions(
      text,
      paginationModel.pageSize,
      paginationModel.page,
    );

    setTimeout(() => {
      setLoading(false);
    }, 300);

    console.log("getRes: ", getRes);

    if (getRes) {
      setTotalQue(getRes.data.total);
      setQuestions(getRes.data.data);
    } else {
      setQuestions([]);
    }
  };

  const handleQueSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(async () => {
      await searchQuestion(text);
    }, 500);
  };

  useEffect(() => {
    handleQueSearch(searchText);
  }, [paginationModel, searchText]);

  // <==================== Add user ====================>
  let {
    control: addQueControl,
    handleSubmit: addQueSubmit,
    reset: addQueReset,
    formState: { errors: addQueError },
  } = useForm({
    resolver: zodResolver(AddQuestionSchema),
    defaultValues: {
      question: "",
    },
  });

  const openAddDialog = () => {
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addQueReset();
    }
  };

  const handleAddQuestion = async (data: AddQuestionSchemaType) => {
    console.log(data);
    setAdding(true);
    const addLevelRes = await addQuestion(data);
    setTimeout(() => {
      setAdding(false);

      console.log(addLevelRes);

      if (addLevelRes && addLevelRes.status === 201) {
        toast.success(addLevelRes.data.message);
        handleQueSearch(searchText);
        closeAddDialog();
      }
    }, 300);
  };

  // <==================== Edit Mode ====================>
  let {
    control: editQueControl,
    handleSubmit: editQueSubmit,
    reset: editQueReset,
    setValue: editQueSetVal,
    formState: { errors: editQueError },
  } = useForm({
    resolver: zodResolver(EditQuestionSchema),
    defaultValues: {
      question: "",
      isActive: false,
    },
  });

  const openEditDialog = async (question_id: string) => {
    console.log("question_id: ", question_id);
    setFetchingQue(true);

    if (question_id) {
      const fetchQuestion = await fetchQuestionById(question_id);

      console.log("fetchQuestion: ", fetchQuestion);

      if (fetchQuestion && fetchQuestion.data.data) {
        editQueSetVal("question", fetchQuestion.data.data.question);
        editQueSetVal("isActive", fetchQuestion.data.data.isActive);
      }
    }
    setFetchingQue(false);
  };

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({
        status: false,
        actionType: null,
        id: null,
      });
      editQueReset();
    }
  };

  const handleSaveQuetion = async (data: any) => {
    if (!editDialog.id) {
      toast.error("Level id do not found!");
      throw new Error("Level id do not found!");
    }

    console.log(data);
    setAdding(true);
    const editLevelRes = await editQuestion(editDialog.id, data);
    setAdding(false);

    console.log(editLevelRes);

    if (editLevelRes && editLevelRes.status === 200) {
      toast.success(editLevelRes.data.message);
      handleQueSearch(searchText);
      closeEditDialog();
    }
  };

  // <==================== Delete user ====================>
  const handleDeleteQuestion = async () => {
    if (!editDialog.id) {
      toast.error("Level id do not found!");
      throw new Error("Level id do not found!");
    }

    setAdding(true);
    const delLevelRes = await deleteQuestion(editDialog.id);
    setAdding(false);

    console.log(delLevelRes);

    if (delLevelRes && delLevelRes.status === 200) {
      toast.success(delLevelRes.data.message);
      handleQueSearch(searchText);
      closeEditDialog();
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
            className="bg-primary text-center cursor-pointer p-2 rounded-sm text-white flex items-center gap-1"
          >
            <LuFilter />
            <span>Filter</span>
          </button>
          <button
            type="button"
            className="bg-primary text-center cursor-pointer p-2 rounded-sm text-white flex items-center gap-1"
          >
            <span>Import</span>
          </button>
          <button
            type="button"
            className="bg-primary text-center cursor-pointer p-2 rounded-sm text-white flex items-center gap-1"
            onClick={openAddDialog}
          >
            <FiPlus />
            <span>Add Question</span>
          </button>
        </div>
      </div>

      {/* Question Table */}
      <div className={`flex-1 flex flex-col px-6 pb-6`}>
        {/* Search Question.. */}
        <div className="relative m-4 ms-0">
          <input
            type="text"
            value={searchText}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
              setSearchText(event.target.value)
            }
            className=" border border-slate-200 rounded-sm p-1.5 px-10 w-sm placeholder:font-semibold placeholder:text-sm"
            placeholder="Search for level..."
          />

          <button
            type="button"
            className="h-full px-2.5 rounded-sm absolute left-0 top-1/2 -translate-y-1/2 cursor-pointer hover:scale-105"
          >
            <IoSearch className="text-lg" />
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
                pageSizeOptions={[5, 10]}
                disableRowSelectionOnClick
                checkboxSelection
                sx={{ border: 0 }}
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

          <div className="mb-7 flex gap-7">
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
            {/* Question */}
            <div className="mb-3">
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
                    <p className="min-h-5 text-sm text-red-600">
                      {editQueError.question
                        ? editQueError.question.message
                        : ""}
                    </p>
                  </>
                )}
              />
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
          <p className="mb-7 text-lg font-semibold">Are you sure?</p>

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
