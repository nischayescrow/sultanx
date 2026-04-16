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
import {
  deleteFeedback,
  editFeedback,
  fetchFeedbackById,
  searchFeedbacks,
} from "../features/user-feedback/services/feedback.service";
import {
  EditFeedbackSchema,
  type EditFeedbackSchemaType,
} from "../features/user-feedback/schemas/feedback.schema";
import { FaTrash } from "react-icons/fa";
import type { EditFeedbackPayload } from "../features/user-feedback/types/feedback.type";

const UserFeedback = () => {
  let debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingFB, setFetchingFB] = useState(false);
  const [searchText, setSearchText] = useState("");

  const [totalFB, setTotalFB] = useState<number>(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [feedbacks, setFeedbacks] = useState<FeedbackQueDoc[]>([]);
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
      field: "user_id",
      headerName: "User Id",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "rating",
      headerName: "Rating",
      type: "number",
      headerAlign: "center",
      align: "center",
      width: 100,
    },
    {
      field: "description",
      headerName: "Description",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 350,
    },
    {
      field: "questions",
      headerName: "Answers",
      width: 130,
      headerAlign: "center",
      align: "center",
      renderCell: (params) => (
        <Button
          variant="contained"
          type="button"
          disableRipple
          sx={{ textTransform: "none" }}
          onClick={() => {
            setEditDialog({
              status: true,
              actionType: "edit",
              id: String(params.id),
            });
          }}
        >
          View
        </Button>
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
        return (
          <button
            className="w-full h-full text-red-600 cursor-pointer flex items-center justify-center text-lg"
            onClick={() => {
              setEditDialog({
                status: true,
                actionType: "delete",
                id: String(params.id),
              });
            }}
          >
            <FaTrash />
          </button>
        );
      },
    },
  ];

  // <==================== GetAllUsers OR SearchUser ====================>
  const searchFeedback = async (text: string = "") => {
    setLoading(true);
    const getRes = await searchFeedbacks(
      text,
      paginationModel.pageSize,
      paginationModel.page,
    );

    setTimeout(() => {
      setLoading(false);
    }, 300);

    console.log("getRes: ", getRes);

    if (getRes) {
      setTotalFB(getRes.data.total);
      setFeedbacks(getRes.data.data);
    } else {
      setFeedbacks([]);
    }
  };

  const handleQueSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(async () => {
      await searchFeedback(text);
    }, 500);
  };

  useEffect(() => {
    handleQueSearch(searchText);
  }, [paginationModel, searchText]);

  // <==================== Add user ====================>
  // let {
  //   control: addQueControl,
  //   handleSubmit: addQueSubmit,
  //   reset: addQueReset,
  //   formState: { errors: addQueError },
  // } = useForm({
  //   resolver: zodResolver(AddQuestionSchema),
  //   defaultValues: {
  //     question: "",
  //   },
  // });

  // const openAddDialog = () => {
  //   setAddDialog(true);
  // };

  // const closeAddDialog = () => {
  //   if (!adding) {
  //     setAddDialog(false);
  //     addQueReset();
  //   }
  // };

  // const handleAddQuestion = async (data: AddQuestionSchemaType) => {
  //   console.log(data);
  //   setAdding(true);
  //   const addLevelRes = await addQuestion(data);
  //   setTimeout(() => {
  //     setAdding(false);

  //     console.log(addLevelRes);

  //     if (addLevelRes && addLevelRes.status === 201) {
  //       toast.success(addLevelRes.data.message);
  //       handleQueSearch(searchText);
  //       closeAddDialog();
  //     }
  //   }, 300);
  // };

  // <==================== Edit Mode ====================>
  let {
    control: editControl,
    handleSubmit: editSubmit,
    reset: editQueReset,
    setValue: editSetVal,
    getValues: editGetVal,
    formState: { errors: editError },
  } = useForm({
    resolver: zodResolver(EditFeedbackSchema),
    defaultValues: {
      user_id: "",
      rating: 0,
      description: "",
      questions: [],
    },
  });

  const openEditDialog = async (feedback_id: string) => {
    console.log("feedback_id: ", feedback_id);
    setFetchingFB(true);

    if (feedback_id) {
      const fetchQuestion = await fetchFeedbackById(feedback_id);

      console.log("fetchQuestion: ", fetchQuestion);

      if (fetchQuestion && fetchQuestion.data.data) {
        editSetVal("user_id", fetchQuestion.data.data.user_id);
        editSetVal("rating", fetchQuestion.data.data.rating);
        editSetVal("description", fetchQuestion.data.data.description);
        editSetVal("questions", fetchQuestion.data.data.questions);
      }
    }
    setFetchingFB(false);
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

  const handleSaveFeedback = async (data: EditFeedbackSchemaType) => {
    if (!editDialog.id) {
      toast.error("Feedback do not found!");
      throw new Error("Feedback do not found!");
    }

    // console.log(data);

    let playload: EditFeedbackPayload = {
      rating: data.rating as number,
      description: data.description,
      questions: {},
    };

    if (data.questions && data.questions.length > 0) {
      data.questions.map((q) => {
        playload.questions[q.question_id] = q.answer;
      });
    }

    // console.log("edit-playload: ", playload);

    setAdding(true);
    const editLevelRes = await editFeedback(editDialog.id, playload);
    setAdding(false);

    console.log(editLevelRes);

    if (editLevelRes && editLevelRes.status === 200) {
      toast.success(editLevelRes.data.message);
      handleQueSearch(searchText);
      closeEditDialog();
    }
  };

  // <==================== Delete user ====================>
  const handleDeleteFeedback = async () => {
    if (!editDialog.id) {
      toast.error("Feedback id do not found!");
      throw new Error("Feedback id do not found!");
    }

    setAdding(true);
    const delLevelRes = await deleteFeedback(editDialog.id);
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
          <p className="text-xl font-bold">User Feedbacks</p>
          <p>Manage your user feedbacks</p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            className="bg-primary text-center cursor-pointer p-2 rounded-sm text-white flex items-center gap-1"
          >
            <LuFilter />
            <span>Filter</span>
          </button>
          {/* <button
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
          </button> */}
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
                rows={feedbacks}
                rowCount={totalFB}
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

      {/* Edit Level dialog */}
      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "edit"}
        headerText="Edit Feedback"
      >
        <div className="relative">
          {fetchingFB && <BlockLoader />}

          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            onSubmit={editSubmit(handleSaveFeedback)}
          >
            {/* User Id */}
            <div className="mb-3">
              <Controller
                name="user_id"
                control={editControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="User Id"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editError.user_id ? editError.user_id.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Rating */}
            <div className="mb-3">
              <Controller
                name="rating"
                control={editControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Rating"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={(ele) => onChange(Number(ele.target.value))}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editError.rating ? editError.rating.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Description */}
            <div className="mb-3">
              <Controller
                name="description"
                control={editControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      multiline
                      minRows={3}
                      type="text"
                      fullWidth
                      size="small"
                      label="Description"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editError.user_id ? editError.user_id.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {editGetVal("questions")?.map((que, inx) => (
              <div key={`user-feddback-${inx}`} className="mb-3">
                <p className="font-semibold mb-3">{que.question}</p>
                <Controller
                  name={`questions.${inx}.answer`}
                  control={editControl}
                  render={({ field: { onChange, value, name } }) => (
                    <>
                      <TextField
                        type="text"
                        fullWidth
                        size="small"
                        label="Answer"
                        variant="outlined"
                        name={name}
                        value={value}
                        onChange={onChange}
                        disabled={adding}
                      />
                      <p className="min-h-5 text-sm text-red-600">
                        {editError.questions?.[inx]?.answer
                          ? editError.questions?.[inx]?.answer.message
                          : ""}
                      </p>
                    </>
                  )}
                />
              </div>
            ))}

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
                  {adding ? "Saving..." : "Save Feedback"}
                </div>
              </Button>
            </div>
          </form>
        </div>
      </MyDialog>

      {/* Delete Feedback */}
      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "delete"}
        headerText="Delete Feedback"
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
              onClick={handleDeleteFeedback}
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
                {adding ? "Deleting..." : "Delete Feedback"}
              </div>
            </Button>
          </div>
        </div>
      </MyDialog>
    </div>
  );
};

export default UserFeedback;
