import { FiPlus } from "react-icons/fi";
import { LuRefreshCcw } from "react-icons/lu";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import { IoSearch } from "react-icons/io5";
import { useEffect, useRef, useState } from "react";
import BlockLoader from "../components/common/loader/BlockLoader";
import ActionButtons from "../components/ui/ActionButtons";
import MyDialog from "../components/ui/MyDialog";
import { useForm } from "react-hook-form";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import { zodResolver } from "@hookform/resolvers/zod";
import toast from "react-hot-toast";
import { PaginationOption } from "../components/common/Constants";
import {
  ChallengeFormSchema,
  challengeDefaultValues,
  type ChallengeFormType,
} from "../features/challenge/schemas/challenge.schema";
import type {
  ChallengeDoc,
  ChallengeFullDoc,
} from "../features/challenge/challenge.type";
import {
  addChallenge,
  checkChallengeDelete,
  deleteChallenge,
  editChallenge,
  fetchChallengeById,
  searchChallenges,
  type ChallengeDeleteCheck,
} from "../features/challenge/services/challenge.service";
import ChallengeFormFields from "../features/challenge/components/ChallengeFormFields";
import { fetchAllMode } from "../features/gamemode/services/gameMode.service";

const Challenge = () => {
  const debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingDoc, setFetchingDoc] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [totalRows, setTotalRows] = useState(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [rows, setRows] = useState<ChallengeDoc[]>([]);
  const [gameModes, setGameModes] = useState<{ id: string; name: string }[]>(
    [],
  );
  const [addDialog, setAddDialog] = useState(false);
  const [fetchedDoc, setFetchedDoc] = useState<ChallengeFullDoc | null>(null);
  const [deleteCheck, setDeleteCheck] = useState<ChallengeDeleteCheck | null>(
    null,
  );
  const [checkingDelete, setCheckingDelete] = useState(false);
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
      field: "code",
      headerName: "Code",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 250,
    },
    {
      field: "name",
      headerName: "Name",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 250,
    },
    {
      field: "gameModeName",
      headerName: "Game Mode",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 140,
    },
    {
      field: "metric",
      headerName: "Metric",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 200,
    },
    {
      field: "firstXp",
      headerName: "1st XP",
      type: "number",
      headerAlign: "center",
      align: "center",
      width: 80,
    },
    {
      field: "secondXp",
      headerName: "2nd XP",
      type: "number",
      headerAlign: "center",
      align: "center",
      width: 80,
    },
    {
      field: "thirdXp",
      headerName: "3rd XP",
      type: "number",
      headerAlign: "center",
      align: "center",
      width: 80,
    },
    {
      field: "status",
      headerName: "Status",
      type: "string",
      headerAlign: "center",
      align: "center",
      width: 110,
      renderCell: ({ value }) => (
        <p
          className={`font-semibold ${
            value === "active" ? "text-green-600" : "text-slate-500"
          }`}
        >
          {value === "active" ? "Active" : "Inactive"}
        </p>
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
      renderCell: (params) => (
        <ActionButtons rowId={params.row.id} method={setEditDialog} />
      ),
    },
  ];

  const searchAll = async (txt: string) => {
    setLoading(true);
    try {
      const res = await searchChallenges(
        txt,
        paginationModel.pageSize,
        paginationModel.page,
      );
      setTotalRows(res.data.total);
      setRows(res.data.data);
    } catch (error: any) {
      setRows([]);
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setTimeout(() => setLoading(false), 300);
    }
  };

  const handleSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(async () => {
      await searchAll(text);
    }, 500);
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await searchAll(searchText);
  };

  const loadGameModes = async () => {
    try {
      const modeRes = await fetchAllMode(100, 0);
      if (modeRes?.data?.data) {
        setGameModes(
          modeRes.data.data.map((md: { id: string; name: string }) => ({
            id: md.id,
            name: md.name,
          })),
        );
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    }
  };

  useEffect(() => {
    loadGameModes();
  }, []);

  useEffect(() => {
    handleSearch(searchText);
  }, [paginationModel, searchText]);

  const {
    control: addControl,
    handleSubmit: addSubmit,
    reset: addReset,
    formState: { errors: addError },
  } = useForm<ChallengeFormType>({
    resolver: zodResolver(ChallengeFormSchema),
    defaultValues: challengeDefaultValues,
  });

  const {
    control: editControl,
    handleSubmit: editSubmit,
    reset: editReset,
    formState: { errors: editError },
  } = useForm<ChallengeFormType>({
    resolver: zodResolver(ChallengeFormSchema),
    defaultValues: challengeDefaultValues,
  });

  const openAddDialog = () => {
    addReset(challengeDefaultValues);
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addReset(challengeDefaultValues);
    }
  };

  const handleAdd = async (data: ChallengeFormType) => {
    setAdding(true);
    try {
      const res = await addChallenge(data);
      if (res.status === 201) {
        toast.success(res.data.message);
        handleSearch(searchText);
        closeAddDialog();
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setTimeout(() => setAdding(false), 300);
    }
  };

  const openEditDialog = async (challengeId: string) => {
    setFetchingDoc(true);
    setFetchedDoc(null);
    try {
      const res = await fetchChallengeById(challengeId);
      const doc = res?.data?.data as ChallengeFullDoc | undefined;
      if (doc) {
        setFetchedDoc(doc);
        editReset({
          code: doc.code,
          name: doc.name?.en ?? "",
          description: doc.description?.en ?? "",
          gameMode: doc.gameMode,
          status: doc.status,
          metric: doc.metric,
          firstXp: doc.firstXp,
          secondXp: doc.secondXp,
          thirdXp: doc.thirdXp,
          metaDataJson: JSON.stringify(doc.metaData ?? {}, null, 2),
        });
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setFetchingDoc(false);
    }
  };

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({ status: false, actionType: null, id: null });
      setFetchedDoc(null);
      setDeleteCheck(null);
      editReset(challengeDefaultValues);
    }
  };

  const openDeleteDialog = async (challengeId: string) => {
    setCheckingDelete(true);
    setDeleteCheck(null);
    try {
      const res = await checkChallengeDelete(challengeId);
      setDeleteCheck(res.data);
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
      setEditDialog({ status: false, actionType: null, id: null });
    } finally {
      setCheckingDelete(false);
    }
  };

  const handleSave = async (data: ChallengeFormType) => {
    if (!editDialog.id) {
      toast.error("Challenge id not found!");
      return;
    }

    setAdding(true);
    try {
      const res = await editChallenge(editDialog.id, data);
      if (res.status === 200) {
        toast.success(res.data.message);
        handleSearch(searchText);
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

  const handleDelete = async () => {
    if (!editDialog.id) {
      toast.error("Challenge id not found!");
      return;
    }

    setAdding(true);
    try {
      const res = await deleteChallenge(editDialog.id);
      if (res.status === 200) {
        toast.success(res.data.message);
        handleSearch(searchText);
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
    if (editDialog.status && editDialog.id) {
      if (
        editDialog.actionType === "edit" ||
        editDialog.actionType === "view"
      ) {
        openEditDialog(editDialog.id);
      }
      if (editDialog.actionType === "delete") {
        openDeleteDialog(editDialog.id);
      }
    }
  }, [editDialog]);

  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 flex items-center justify-between mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-xl font-bold">Challenges</p>
          <p>Manage FreeToPlay challenge definitions and XP rewards</p>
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

      <div className="flex-1 flex flex-col px-6 pb-6">
        <div className="flex items-center justify-between gap-3 m-4 ms-0">
          <div className="relative w-full min-w-[280px] max-w-[480px]">
            <input
              type="text"
              value={searchText}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                setSearchText(event.target.value)
              }
              className="border border-slate-200 rounded-sm h-10 px-10 w-full placeholder:font-semibold placeholder:text-sm"
              placeholder="Search by id, code, name, metric, status..."
            />
            <button
              type="button"
              className="h-10 px-2.5 rounded-sm absolute left-0 top-0 cursor-pointer hover:scale-105 flex items-center"
            >
              <IoSearch className="text-lg" />
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              className="bg-primary text-center cursor-pointer h-10 px-3 rounded-sm text-white flex items-center gap-1"
              onClick={openAddDialog}
            >
              <FiPlus />
              <span>Add Challenge</span>
            </button>
          </div>
        </div>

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
                rows={rows}
                rowCount={totalRows}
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

        <MyDialog
          onClose={closeAddDialog}
          open={addDialog}
          headerText="Add Challenge"
        >
          <form onSubmit={addSubmit(handleAdd)}>
            <ChallengeFormFields
              control={addControl}
              errors={addError}
              disabled={adding}
              gameModes={gameModes}
            />

            <div className="flex gap-7 p-7 pt-0">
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
                {adding ? (
                  <CircularProgress size={22} color="inherit" />
                ) : (
                  "Add"
                )}
              </Button>
            </div>
          </form>
        </MyDialog>

        <MyDialog
          onClose={closeEditDialog}
          open={
            editDialog.status &&
            (editDialog.actionType === "edit" ||
              editDialog.actionType === "view")
          }
          headerText={
            editDialog.actionType === "view"
              ? "View Challenge"
              : "Edit Challenge"
          }
        >
          {fetchingDoc ? (
            <div className="w-[720px] max-w-[90vw] p-10 flex justify-center">
              <CircularProgress />
            </div>
          ) : (
            <form
              onSubmit={
                editDialog.actionType === "view"
                  ? (e) => e.preventDefault()
                  : editSubmit(handleSave)
              }
            >
              <ChallengeFormFields
                control={editControl}
                errors={editError}
                disabled={adding || editDialog.actionType === "view"}
                gameModes={gameModes}
                lockCode
                nameTranslations={fetchedDoc?.name ?? null}
                descriptionTranslations={fetchedDoc?.description ?? null}
              />
              <div className="flex gap-7 p-7 pt-0">
                <Button
                  fullWidth
                  type="button"
                  variant="contained"
                  color="error"
                  onClick={closeEditDialog}
                  disabled={adding}
                >
                  {editDialog.actionType === "view" ? "Close" : "Cancel"}
                </Button>
                {editDialog.actionType === "edit" && (
                  <Button
                    fullWidth
                    type="submit"
                    variant="contained"
                    disabled={adding}
                  >
                    {adding ? (
                      <CircularProgress size={22} color="inherit" />
                    ) : (
                      "Save"
                    )}
                  </Button>
                )}
              </div>
            </form>
          )}
        </MyDialog>

        <MyDialog
          onClose={closeEditDialog}
          open={editDialog.status && editDialog.actionType === "delete"}
          headerText="Delete Challenge"
        >
          <div className="w-md p-7 bg-white rounded-sm shadow-md">
            {checkingDelete ? (
              <div className="py-8 flex justify-center">
                <CircularProgress />
              </div>
            ) : deleteCheck?.canDelete === false ? (
              <>
                <p className="mb-4 text-red-600 font-semibold">
                  This challenge cannot be deleted because it is linked to one
                  or more score configs.
                </p>
                <p className="mb-4">
                  Remove this challenge from the following score config(s)
                  first, then try again:
                </p>
                <ul className="mb-6 list-disc pl-5 space-y-1">
                  {deleteCheck.linkedScoreConfigs.map((config) => (
                    <li key={config.id}>
                      {config.gameModeName} (Score Config: {config.id})
                    </li>
                  ))}
                </ul>
                <Button
                  fullWidth
                  type="button"
                  variant="contained"
                  onClick={closeEditDialog}
                >
                  Close
                </Button>
              </>
            ) : (
              <>
                <p className="mb-6">
                  Are you sure you want to delete this challenge?
                </p>
                <div className="flex gap-7">
                  <Button
                    fullWidth
                    type="button"
                    variant="contained"
                    color="inherit"
                    onClick={closeEditDialog}
                    disabled={adding}
                  >
                    Cancel
                  </Button>
                  <Button
                    fullWidth
                    type="button"
                    variant="contained"
                    color="error"
                    onClick={handleDelete}
                    disabled={adding}
                  >
                    {adding ? (
                      <CircularProgress size={22} color="inherit" />
                    ) : (
                      "Delete"
                    )}
                  </Button>
                </div>
              </>
            )}
          </div>
        </MyDialog>
      </div>
    </div>
  );
};

export default Challenge;
