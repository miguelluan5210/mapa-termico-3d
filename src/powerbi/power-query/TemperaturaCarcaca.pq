let
    Fonte = Sql.Database("servidor-sql", "BD_Processo", [Query="SELECT [Id],[Forno]#(lf)      ,[Dt_Medicao]#(lf)      ,[Local]#(lf)      ,[Valor]#(lf)      ,[Usuario]#(lf)  FROM [BD_Processo].[dbo].[vwTemperaturas] where [Dt_Medicao]>=getdate()-365"]),
    #"Colunas Renomeadas" = Table.RenameColumns(Fonte,{{"Local", "Zona"}, {"Valor", "Temperatura"}, {"Id", "ID"}}),
    #"Personalização Adicionada" = Table.AddColumn(#"Colunas Renomeadas", "Status", each if [Temperatura] = -1 then "Status" else "OK"),
    #"Personalização Adicionada1" = Table.AddColumn(#"Personalização Adicionada", "Temp_Grafico", each if [Temperatura] = -1 then null else [Temperatura]),
    #"Tipo Alterado" = Table.TransformColumnTypes(#"Personalização Adicionada1",{{"Temp_Grafico", type number}}),
    #"Linhas Filtradas" = Table.SelectRows(#"Tipo Alterado", each true),
    #"Personalização Adicionada2" = Table.AddColumn(#"Linhas Filtradas", "Dt_hora", each DateTime.From(
    Date.From([Dt_Medicao])
) + #duration(
    0,
    Time.Hour(DateTime.Time([Dt_Medicao])),
    0,
    0
))
in
    #"Personalização Adicionada2"
