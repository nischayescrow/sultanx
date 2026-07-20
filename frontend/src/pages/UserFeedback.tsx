import toast from "react-hot-toast";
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
import type {
  EditFeedbackPayload,
  FeedbackDocType,
  FeedbackFullDocType,
  QuestionsType,
} from "../features/user-feedback/types/feedback.type";
import type { LocalizedTextType } from "../types/common.type";
import { PaginationOption } from "../components/common/Constants";

const toEnglishText = (
  value: string | LocalizedTextType | null | undefined,
): string => (typeof value === "string" ? value : (value?.en ?? ""));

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
  const [feedbacks, setFeedbacks] = useState<FeedbackDocType[]>([]);
  // const [addDialog, setAddDialog] = useState(false);
  const [editDialog, setEditDialog] = useState<{
    status: boolean;
    actionType: "view" | "edit" | "delete" | null;
    id: string | null;
  }>({
    status: false,
    actionType: null,
    id: null,
  });

  const [fetchedDoc, setFetchedDoc] = useState<FeedbackFullDocType | null>(
    null,
  );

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
      field: "userId",
      headerName: "User Id",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "userName",
      headerName: "User Name",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 180,
      renderCell: ({ value }) => <p className="capitalize">{value}</p>,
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

  const searchFeedback = async (text: string = "") => {
    setLoading(true);
    try {
      const getRes = await searchFeedbacks(
        text,
        paginationModel.pageSize,
        paginationModel.page,
      );
      setTotalFB(getRes.data.total);
      setFeedbacks(getRes.data.data);
    } catch (error: any) {
      setFeedbacks([]);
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
      await searchFeedback(text);
    }, 500);
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await searchFeedback(searchText);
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
      userId: "",
      rating: 0,
      description: "",
      questions: [],
    },
  });

  const openEditDialog = async (feedbackId: string) => {
    setFetchingFB(true);
    try {
      if (feedbackId) {
        const fetchQuestion = await fetchFeedbackById(feedbackId);
        if (fetchQuestion?.data?.data) {
          const doc = fetchQuestion.data.data as FeedbackFullDocType;
          const questions: QuestionsType[] = (doc.questions ?? []).map((q) => ({
            questionId: q.questionId,
            question: toEnglishText(q.question),
            answer: toEnglishText(q.answer),
          }));

          setFetchedDoc(doc);
          editSetVal("userId", doc.userId);
          editSetVal("rating", doc.rating);
          editSetVal("description", doc.description);
          editSetVal("questions", questions);
        }
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setFetchingFB(false);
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
    }
  };

  const handleSaveFeedback = async (data: EditFeedbackSchemaType) => {
    if (!editDialog.id) {
      toast.error("Feedback do not found!");
      return;
    }

    const playload: EditFeedbackPayload = {
      rating: data.rating as number,
      description: data.description,
      questions: {},
    };

    if (data.questions && data.questions.length > 0) {
      data.questions.forEach((q) => {
        playload.questions[q.questionId] = q.answer;
      });
    }

    setAdding(true);
    try {
      const editLevelRes = await editFeedback(editDialog.id, playload);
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

  const handleDeleteFeedback = async () => {
    if (!editDialog.id) {
      toast.error("Feedback id do not found!");
      return;
    }

    setAdding(true);
    try {
      const delLevelRes = await deleteFeedback(editDialog.id);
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
        <div className="relative m-4 ms-0 w-full min-w-[280px] max-w-[480px]">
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
                pageSizeOptions={PaginationOption}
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
                name="userId"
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

                    {editError.userId ? (
                      <p className="min-h-5 text-sm text-red-600">
                        {editError.userId.message}
                      </p>
                    ) : fetchedDoc ? (
                      <p className="min-h-5 text-sm text-blue-600 capitalize">
                        User name: {fetchedDoc.userName}
                      </p>
                    ) : (
                      <p className="min-h-5 text-sm"></p>
                    )}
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
                      {editError.description
                        ? editError.description.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {editGetVal("questions")?.map((que, inx) => (
              <div key={`user-feddback-${inx}`} className="mb-3">
                <p className="font-semibold mb-3">
                  {toEnglishText(que.question)}
                </p>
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
